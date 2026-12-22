import copy
import inspect
import math

import pytest
import torch
import torch.nn.functional as F

import data
import train
from data import make_loader, normalize, synthetic
from model import SmallCNN
from schedule import make_optimizer, make_scheduler, warmup_cosine
from train import (Config, EarlyStopping, evaluate, fit, load_checkpoint, save_checkpoint,
                   train_epoch)

TRAIN = synthetic(1200, seed=1)
VAL = synthetic(400, seed=2)
_pixels = TRAIN[0].to(torch.float64) / 255  # computed here, so collecting the tests needs none of your code
MEAN = _pixels.mean(dim=(0, 2, 3)).tolist()
STD = _pixels.std(dim=(0, 2, 3), correction=0).tolist()
TRAIN_SET, VAL_SET = TRAIN[:2], VAL[:2]  # (images, labels): fit trains on the noisy labels


def config(**kw):
    base = dict(mean=MEAN, std=STD, epochs=3, batch_size=32, peak_lr=0.05, warmup_epochs=0.5, padding=2)
    return Config(**{**base, **kw})


def small_model(seed=0, dropout=0.1):
    torch.manual_seed(seed)
    return SmallCNN(width=8, num_classes=4, dropout=dropout)


def same_weights(a, b):
    return all(torch.equal(x, y) for x, y in zip(a.state_dict().values(), b.state_dict().values()))


def test_train_epoch_steps_per_batch(monkeypatch):
    model = small_model()
    images, labels, _ = synthetic(200, seed=3)
    cfg = config()
    opt = make_optimizer(model, cfg.peak_lr)
    sched = make_scheduler(opt, total_steps=60, warmup_steps=10, peak_lr=cfg.peak_lr)
    calls = []
    real = data.augment

    def spy(batch, generator, padding=4):
        calls.append(padding)
        return real(batch, generator, padding)

    monkeypatch.setattr(data, "augment", spy)
    monkeypatch.setattr(train, "augment", spy)
    model.eval()
    generator = torch.Generator().manual_seed(0)
    before = generator.get_state()
    loss, acc = train_epoch(model, make_loader(images, labels, 32, shuffle=True, drop_last=True), opt, sched, "cpu",
                            cfg, generator)
    assert not torch.equal(generator.get_state(), before), "augment with the generator you're given"
    assert model.training, "train_epoch puts the model in training mode"
    assert sched.last_epoch == 6, f"200 images in batches of 32 with drop_last: 6 batches, 6 scheduler steps; got {sched.last_epoch}"
    assert math.isclose(opt.param_groups[0]["lr"], warmup_cosine(6, 60, 10, cfg.peak_lr))
    assert calls == [2] * 6, "augment every batch, with config.padding"
    assert math.isfinite(loss) and 0 <= acc <= 1
    calls.clear()
    train_epoch(model, make_loader(images, labels, 32), opt, sched, "cpu", config(augment=False), torch.Generator())
    assert calls == [], "no augmentation when config.augment is False"

    still = small_model(dropout=0.0)
    opt = make_optimizer(still, 1e-12)
    sched = make_scheduler(opt, total_steps=60, warmup_steps=0, peak_lr=1e-12)
    loss, acc = train_epoch(still, make_loader(images, labels, 32), opt, sched, "cpu", config(augment=False),
                            torch.Generator())
    with torch.no_grad():
        logits = torch.cat([still(normalize(x, MEAN, STD)) for x, _ in make_loader(images, labels, 32)])
    assert math.isclose(loss, F.cross_entropy(logits, labels).item(), rel_tol=1e-4), (
        "the epoch's mean loss over all 200 images: weight each batch by its size (the last batch has 8)")
    assert acc == (logits.argmax(1) == labels).sum().item() / 200

    opt = make_optimizer(model, 1e12)
    sched = make_scheduler(opt, total_steps=100, warmup_steps=0, peak_lr=1e12)
    with pytest.raises(FloatingPointError):
        train_epoch(model, make_loader(images, labels, 32), opt, sched, "cpu", cfg, torch.Generator())


def test_evaluate_leaves_the_model_alone():
    model = small_model()
    model.train()
    model(normalize(TRAIN[0][:64], MEAN, STD))  # move the running statistics
    images, labels = VAL[0][:100], VAL[1][:100]
    before = copy.deepcopy(model.state_dict())
    loss, acc = evaluate(model, make_loader(images, labels, 32), "cpu", config())
    assert model.training, "evaluate puts the model back in training mode"
    assert all(torch.equal(before[k], v) for k, v in model.state_dict().items()), (
        "evaluate changes nothing: no steps, and no updates to batch norm's running statistics")
    assert all(p.grad is None for p in model.parameters()), "no gradients: use torch.no_grad()"
    model.eval()
    with torch.no_grad():
        logits = model(normalize(images, MEAN, STD))
    assert math.isclose(loss, F.cross_entropy(logits, labels).item(), rel_tol=1e-5), (
        "the mean over all 100 images: weight each batch's loss by its size (the last batch has 4)")
    assert acc == (logits.argmax(1) == labels).sum().item() / len(labels)
    evaluate(model, make_loader(images, labels, 32), "cpu", config())
    assert not model.training, "a model in eval mode stays in eval mode"


def test_early_stopping():
    stopper = EarlyStopping(patience=2)
    results = []
    for loss in [1.0, 0.9, 0.95, 0.94, 0.89, 0.92]:
        results.append((stopper.step(loss), stopper.should_stop))
    assert results == [(True, False), (True, False), (False, False), (False, True), (True, False), (False, False)]
    assert stopper.best == 0.89
    assert stopper.step(float("nan")) is False and stopper.should_stop, "nan never improves"
    copy_ = EarlyStopping(patience=2)
    copy_.load_state_dict(stopper.state_dict())
    assert copy_.best == 0.89 and copy_.should_stop
    never = EarlyStopping()
    for loss in [1, 2, 3, 4, 5]:
        never.step(loss)
    assert not never.should_stop, "patience None never stops"
    tie = EarlyStopping(patience=1)
    assert tie.step(0.5) and not tie.step(0.5) and tie.should_stop, "an equal loss isn't lower: no new best"
    strict = EarlyStopping(patience=1, min_delta=0.01)
    assert strict.step(0.9) and not strict.step(0.895), "an improvement smaller than min_delta doesn't count"


def make_run(cfg, steps=40):
    model = small_model()
    opt = make_optimizer(model, cfg.peak_lr)
    sched = make_scheduler(opt, steps, 4, cfg.peak_lr)
    return model, opt, sched, EarlyStopping(cfg.patience)


def test_checkpoint_round_trip(tmp_path, monkeypatch):
    cfg = config(patience=3)
    model, opt, sched, stopper = make_run(cfg)
    images, labels, _ = synthetic(96, seed=4)
    train_epoch(model, make_loader(images, labels, 32), opt, sched, "cpu", cfg, torch.Generator())
    stopper.step(0.7)
    stopper.step(0.8)
    path = tmp_path / "last.pt"
    save_checkpoint(path, model, opt, sched, stopper, 1, [{"epoch": 1, "val_loss": 0.7}], cfg)
    assert [p.name for p in tmp_path.iterdir()] == ["last.pt"], "no temporary file left behind"
    raw = torch.load(path, weights_only=True)  # fails if the dict holds anything but plain data and tensors
    assert raw["config"]["patience"] == 3 and raw["config"]["mean"] == MEAN, "save the config as a plain dict"

    model2, opt2, sched2, stopper2 = make_run(cfg)
    epoch, history = load_checkpoint(path, model2, opt2, sched2, stopper2)
    assert epoch == 1 and history == [{"epoch": 1, "val_loss": 0.7}]
    assert same_weights(model, model2)
    assert sched2.last_epoch == sched.last_epoch == 3
    assert stopper2.best == 0.7 and stopper2.bad_epochs == 1, "the stopper's best and its count of bad epochs"
    momentum = [opt.state[p]["momentum_buffer"] for p in model.parameters()]
    momentum2 = [opt2.state[p]["momentum_buffer"] for p in model2.parameters()]
    assert all(torch.equal(a, b) for a, b in zip(momentum, momentum2)), "the optimizer's momentum comes back too"

    unsafe = tmp_path / "unsafe.pt"
    torch.save({**raw, "extra": Config(mean=MEAN, std=STD)}, unsafe)  # a pickled object, not plain data
    with pytest.raises(Exception, match="(?i)weights_only|unpickl"):
        load_checkpoint(unsafe, *make_run(cfg))

    def broken_save(obj, f, *args, **kwargs):
        with open(f, "wb") as out:
            out.write(b"half a checkpoint")
        raise OSError("disk full")

    monkeypatch.setattr(torch, "save", broken_save)
    with pytest.raises(OSError):
        save_checkpoint(path, model, opt, sched, stopper, 2, [], cfg)
    monkeypatch.undo()
    assert load_checkpoint(path, *make_run(cfg))[0] == 1, (
        "a save that fails partway must leave the last good checkpoint whole: write a temporary file, then rename it")


def test_fit_stops_and_keeps_the_best(tmp_path, monkeypatch):
    script = iter([(0.9, 0.5), (0.7, 0.6), (0.8, 0.6), (0.75, 0.6), (0.6, 0.7)])
    seen = []

    def fake_evaluate(model, loader, device, cfg):
        seen.append(copy.deepcopy(model.state_dict()))
        return next(script)

    monkeypatch.setattr(train, "evaluate", fake_evaluate)
    seeds = []
    real_loader = train.make_loader

    def recording_loader(*args, **kwargs):
        bound = inspect.signature(real_loader).bind(*args, **kwargs)
        bound.apply_defaults()
        if bound.arguments["shuffle"]:
            seeds.append(bound.arguments["seed"])
        return real_loader(*args, **kwargs)

    monkeypatch.setattr(train, "make_loader", recording_loader)
    model = small_model()
    history = fit(model, TRAIN_SET, VAL_SET, config(epochs=5, patience=2), tmp_path, log=lambda line: None)
    assert seeds == [train.epoch_seed(0, e) for e in range(1, 5)], "a new shuffle each epoch, seeded from its number"
    assert math.isclose(history[0]["lr"], warmup_cosine(37, 5 * 37, 18, 0.05)), "the rate after the epoch's last step"
    assert [row["epoch"] for row in history] == [1, 2, 3, 4], "two epochs without a better loss after epoch 2: stop after 4"
    assert [row["val_loss"] for row in history] == [0.9, 0.7, 0.8, 0.75]
    assert set(history[0]) >= {"epoch", "lr", "train_loss", "train_acc", "val_loss", "val_acc", "seconds"}
    assert all(torch.equal(seen[1][k], v) for k, v in model.state_dict().items()), (
        "fit ends holding epoch 2's weights, the best validation loss, not the last epoch's")
    last = torch.load(tmp_path / "last.pt", weights_only=True)
    assert last["epoch"] == 4
    assert last["scheduler"]["last_epoch"] == 4 * (1200 // 32), (
        "4 epochs of 37 full batches: the training loader drops the last partial batch")


def test_resume_after_a_crash(tmp_path, monkeypatch):
    cfg = config(epochs=3, warmup_epochs=1)
    straight = small_model()
    expected = fit(straight, TRAIN_SET, VAL_SET, cfg, tmp_path / "straight", log=lambda line: None)

    real = train.train_epoch
    count = {"n": 0}

    def dies_in_epoch_3(*args, **kwargs):
        count["n"] += 1
        if count["n"] == 3:
            raise KeyboardInterrupt("the machine was taken away")
        return real(*args, **kwargs)

    monkeypatch.setattr(train, "train_epoch", dies_in_epoch_3)
    crashed = small_model()
    with pytest.raises(KeyboardInterrupt):
        fit(crashed, TRAIN_SET, VAL_SET, cfg, tmp_path / "crash", log=lambda line: None)
    monkeypatch.undo()

    resumed = small_model(seed=99)  # a fresh process: different starting weights, overwritten by the checkpoint
    lines = []
    history = fit(resumed, TRAIN_SET, VAL_SET, cfg, tmp_path / "crash", resume=True, log=lines.append)
    assert any("resumed after epoch 2" in line for line in lines)
    strip = lambda rows: [{k: v for k, v in r.items() if k != "seconds"} for r in rows]
    assert strip(history) == strip(expected), "the resumed run's history matches the straight run's, epoch for epoch"
    assert same_weights(straight, resumed), (
        "resuming after epoch 2 must give exactly the weights of a run that never stopped: restore the optimizer's "
        "momentum, the scheduler's step and the early stopper, and seed each epoch from its number")


def test_learns_the_made_up_images(tmp_path):
    model = small_model()
    history = fit(model, TRAIN_SET, VAL_SET, config(epochs=4), tmp_path, log=lambda line: None)
    assert history[-1]["train_loss"] < history[0]["train_loss"]
    _, clean_acc = evaluate(model, make_loader(VAL[0], VAL[2], 256), "cpu", config())
    assert clean_acc >= 0.95, f"the clean labels of the made-up images should be easy: got {clean_acc:.3f}"
