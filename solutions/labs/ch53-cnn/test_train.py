import copy
import dataclasses
import inspect
import math
import pathlib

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


def must_raise(error, fn, why):
    try:
        fn()
    except error:
        return
    pytest.fail(why)


def is_checkpoint(obj):
    """What fit saves: save_checkpoint's dict for last.pt, a bare state_dict for best.pt."""
    return isinstance(obj, dict) and "optimizer" in obj


def write_half(f):
    """Writes the start of a file to f, a path or a file object, as a save cut short does."""
    if hasattr(f, "write"):
        f.write(b"half a checkpoint")
    else:
        pathlib.Path(f).write_bytes(b"half a checkpoint")


def test_train_epoch_steps_per_batch(monkeypatch):
    model = small_model()
    images, labels, _ = synthetic(200, seed=3)
    cfg = config()
    opt = make_optimizer(model, cfg.peak_lr)
    sched = make_scheduler(opt, total_steps=60, warmup_steps=10, peak_lr=cfg.peak_lr)
    calls, augmented = [], []
    real = data.augment

    def spy(batch, generator, padding=4):
        calls.append((padding, batch.dtype))
        augmented.append(real(batch, generator, padding))
        return augmented[-1]

    monkeypatch.setattr(data, "augment", spy)
    monkeypatch.setattr(train, "augment", spy)
    modes, inputs, positions = [], [], []

    def watch(module, args, kwargs, output):
        modes.append(all(m.training for m in module.modules()))
        inputs.append(args[0] if args else next(iter(kwargs.values())))

    hook = model.register_forward_hook(watch, with_kwargs=True)
    opt.register_step_pre_hook(lambda optimizer, args, kwargs: positions.append(sched.last_epoch))
    model.eval()
    generator = torch.Generator().manual_seed(0)
    before = generator.get_state()
    loss, acc = train_epoch(model, make_loader(images, labels, 32, shuffle=True, drop_last=True), opt, sched, "cpu",
                            cfg, generator)
    hook.remove()
    assert not torch.equal(generator.get_state(), before), "augment with the generator you're given"
    assert modes == [True] * 6, (
        f"every batch runs in training mode: call model.train() before the loop; the six batches ran as {modes}")
    assert model.training, "train_epoch leaves the model in training mode"
    assert sched.last_epoch == 6, f"200 images in batches of 32 with drop_last: 6 batches, 6 scheduler steps; got {sched.last_epoch}"
    assert positions == list(range(6)), (
        "step the optimizer, then the scheduler: at the optimizer's k-th step the scheduler has taken k - 1 steps "
        f"(0, 1, ..., 5); it had taken {positions}")
    assert math.isclose(opt.param_groups[0]["lr"], warmup_cosine(6, 60, 10, cfg.peak_lr))
    assert calls == [(2, torch.uint8)] * 6, (
        "augment every batch, with config.padding, on the uint8 images, before normalizing them")
    assert all(torch.allclose(x, normalize(a, MEAN, STD), atol=1e-6) for x, a in zip(inputs, augmented)), (
        "the model reads each augmented batch normalized with config.mean and config.std")
    assert type(loss) is float and type(acc) is float, (
        f"return Python floats (loss.item()), not tensors: got {type(loss).__name__} and {type(acc).__name__}")
    assert math.isfinite(loss) and 0 <= acc <= 1
    calls.clear()
    train_epoch(model, make_loader(images, labels, 32), opt, sched, "cpu", config(augment=False), torch.Generator())
    assert calls == [], "no augmentation when config.augment is False"

    yours, by_hand = small_model(dropout=0.0), small_model(dropout=0.0)
    opt = make_optimizer(yours, 0.05)
    loss, acc = train_epoch(yours, make_loader(images, labels, 32, drop_last=True), opt, make_scheduler(opt, 60, 0, 0.05),
                            "cpu", config(augment=False), torch.Generator())
    opt = make_optimizer(by_hand, 0.05)
    sched = make_scheduler(opt, 60, 0, 0.05)
    by_hand.train()
    losses, right = [], 0
    for x, y in make_loader(images, labels, 32, drop_last=True):
        logits = by_hand(normalize(x, MEAN, STD))
        losses.append(F.cross_entropy(logits, y))
        right += (logits.argmax(1) == y).sum().item()
        opt.zero_grad()
        losses[-1].backward()
        opt.step()
        sched.step()
    assert all(torch.allclose(a, b, atol=1e-4) for a, b in zip(yours.parameters(), by_hand.parameters())), (
        "each step uses the gradient of its own batch's mean cross-entropy: zero the gradients first, and don't scale them")
    assert math.isclose(loss, sum(losses).item() / 6, rel_tol=1e-4) and math.isclose(acc, right / 192), (
        f"average over the 192 images the epoch saw: drop_last left 8 of the 200 out, so len(loader.dataset) is too many. "
        f"Expected accuracy {right / 192:.4f}, got {acc:.4f}")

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

    blown = small_model()
    opt = make_optimizer(blown, cfg.peak_lr)
    sched = make_scheduler(opt, total_steps=60, warmup_steps=0, peak_lr=cfg.peak_lr)
    forwards, steps = [], []

    def third_batch_infinite(module, args, output):
        forwards.append(1)
        if len(forwards) == 3:  # class 0's logit is -inf: each image labeled 0 has an infinite loss, so the mean is inf
            return output + torch.tensor([-math.inf, 0.0, 0.0, 0.0])

    blown.register_forward_hook(third_batch_infinite)
    opt.register_step_pre_hook(lambda optimizer, args, kwargs: steps.append(1))
    must_raise(FloatingPointError, lambda: train_epoch(blown, make_loader(images, labels, 32), opt, sched, "cpu",
                                                       config(augment=False), torch.Generator()),
               "the third batch's loss is inf: raise FloatingPointError (torch.isfinite catches inf as well as nan)")
    assert len(steps) == 2, (
        f"raise as soon as a loss isn't finite, before stepping on it: expected 2 optimizer steps, got {len(steps)}")


def test_evaluate_leaves_the_model_alone():
    model = small_model()
    model.train()
    model(normalize(TRAIN[0][:64], MEAN, STD))  # move the running statistics
    images, labels = VAL[0][:100], VAL[1][:100]
    before = copy.deepcopy(model.state_dict())
    grad_modes, eval_modes = [], []

    def watch(module, args, output):
        grad_modes.append(torch.is_grad_enabled())
        eval_modes.append(not any(m.training for m in module.modules()))

    hook = model.register_forward_hook(watch)
    loss, acc = evaluate(model, make_loader(images, labels, 32), "cpu", config())
    hook.remove()
    assert grad_modes and not any(grad_modes), (
        "run the model under torch.no_grad(), so no graph is kept for a backward pass that never comes: "
        f"gradients were on for {sum(grad_modes)} of {len(grad_modes)} batches")
    assert all(eval_modes), "every batch runs in evaluation mode (model.eval())"
    assert model.training, "evaluate puts the model back in training mode"
    assert type(loss) is float and type(acc) is float, (
        f"return Python floats, not tensors: got {type(loss).__name__} and {type(acc).__name__}")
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
    assert {k: type(v) for k, v in stopper.state_dict().items()} == {"best": float, "bad_epochs": int}, (
        "state_dict() holds best and bad_epochs as plain Python numbers, a float and an int")
    copy_ = EarlyStopping(patience=2)
    copy_.load_state_dict(stopper.state_dict())
    assert copy_.best == 0.89 and copy_.should_stop
    never = EarlyStopping()
    for loss in [1, 2, 3, 4, 5]:
        never.step(loss)
    assert not never.should_stop, "patience None never stops"
    tie = EarlyStopping(patience=1)
    assert tie.step(0.5) and not tie.step(0.5) and tie.should_stop, "an equal loss isn't lower: no new best"
    strict = EarlyStopping(patience=3, min_delta=0.01)
    assert [strict.step(loss) for loss in [0.9, 0.895, 0.888]] == [True, False, True], (
        "with min_delta 0.01, a new best is lower than the best so far, 0.9, by more than 0.01: 0.895 isn't "
        "(an improvement smaller than min_delta doesn't count), and 0.888 is, though it's only 0.007 below 0.895")
    assert strict.best == 0.888 and strict.bad_epochs == 0, "0.888 is the new best, and the count starts again"
    creeping = EarlyStopping(patience=2, min_delta=0.01)
    assert [(creeping.step(loss), creeping.should_stop) for loss in [0.9, 0.895, 0.892]] == [
        (True, False), (False, False), (False, True)], (
        "a loss lower by less than min_delta counts as an epoch without improvement: two in a row, with patience 2, stop")
    absolute = EarlyStopping(min_delta=0.01)
    assert [absolute.step(loss) for loss in [2.0, 1.985]] == [True, True], (
        "min_delta is an amount of loss, not a share of it: 1.985 is lower than 2.0 by more than 0.01")
    for patience in [0, -1]:
        must_raise(ValueError, lambda: EarlyStopping(patience=patience),
                   f"a patience of {patience} would stop before the first epoch: EarlyStopping(patience={patience}) "
                   "raises ValueError")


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
    written = []
    real_save = torch.save

    def recording_save(obj, f, *args, **kwargs):
        written.append(getattr(f, "name", None) if hasattr(f, "write") else f)
        return real_save(obj, f, *args, **kwargs)

    monkeypatch.setattr(torch, "save", recording_save)
    synced = []
    real_fsync = train.os.fsync
    monkeypatch.setattr(train.os, "fsync", lambda fd: (synced.append(fd), real_fsync(fd))[1])
    save_checkpoint(path, model, opt, sched, stopper, 1, [{"epoch": 1, "val_loss": 0.7}], cfg)
    monkeypatch.undo()
    assert len(synced) >= 2, (
        "save with write_atomically, which syncs the file and its folder: a rename alone survives a crash, "
        "not a power cut")
    assert all(pathlib.Path(f).parent == tmp_path for f in written if f is not None), (
        f"write the temporary file beside path, in {tmp_path}, so the rename stays on one file system and is "
        f"atomic: torch.save wrote to {written}")
    assert [p.name for p in tmp_path.iterdir()] == ["last.pt"], "no temporary file left behind"
    raw = torch.load(path, weights_only=True)  # fails if the dict holds anything but plain data and tensors
    assert raw["config"]["patience"] == 3 and raw["config"]["mean"] == MEAN, "save the config as a plain dict"

    model2, opt2, sched2, stopper2 = make_run(cfg)
    places = []
    real_load = torch.load

    def recording_load(*args, **kwargs):
        places.append(inspect.signature(real_load).bind(*args, **kwargs).arguments.get("map_location"))
        return real_load(*args, **kwargs)

    monkeypatch.setattr(torch, "load", recording_load)
    epoch, history = load_checkpoint(path, model2, opt2, sched2, stopper2, device="cpu")
    monkeypatch.undo()
    assert [str(p) for p in places] == ["cpu"], (
        f"load with torch.load(..., map_location=device), so a checkpoint saved on a GPU loads anywhere: got {places}")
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
    partial = tmp_path / "partial.pt"
    torch.save({**raw, "model": dict(list(raw["model"].items())[:-1])}, partial)  # the last weight is missing
    must_raise(RuntimeError, lambda: load_checkpoint(partial, *make_run(cfg)),
               "a checkpoint missing one of the model's weights must fail to load, not leave that weight as it was: "
               "keep load_state_dict strict, as it is by default")
    partial.unlink()

    def broken_save(obj, f, *args, **kwargs):
        write_half(f)
        raise OSError("disk full")

    monkeypatch.setattr(torch, "save", broken_save)
    with pytest.raises(OSError):
        save_checkpoint(path, model, opt, sched, stopper, 2, [], cfg)
    monkeypatch.undo()
    assert load_checkpoint(path, *make_run(cfg))[0] == 1, (
        "a save that fails partway must leave the last good checkpoint whole: write a temporary file, then rename it")
    left = sorted(p.name for p in tmp_path.iterdir() if p.name not in ("last.pt", "unsafe.pt"))
    assert not left, f"a failed save removes its temporary file: {left} left behind"


def test_fit_stops_and_keeps_the_best(tmp_path, monkeypatch):
    script = iter([(0.9, 0.51), (0.7, 0.62), (0.8, 0.63), (0.75, 0.64), (0.6, 0.7)])
    seen, evaluated, trained, saves = [], [], [], []

    def fake_evaluate(*args, **kwargs):
        given = inspect.signature(evaluate).bind(*args, **kwargs).arguments
        images, labels = (torch.cat(parts) for parts in zip(*given["loader"]))
        assert torch.equal(labels, VAL_SET[1]) and torch.equal(images, VAL_SET[0]), (
            "evaluate on the validation set: all of its images, in their stored order")
        seen.append(copy.deepcopy(given["model"].state_dict()))
        evaluated.append(next(script))
        return evaluated[-1]

    real_train_epoch = train.train_epoch

    def recording_train_epoch(*args, **kwargs):
        trained.append(real_train_epoch(*args, **kwargs))
        return trained[-1]

    real_save = torch.save

    def recording_save(obj, f, *args, **kwargs):
        saves.append("last.pt" if is_checkpoint(obj) else "best.pt")
        target = getattr(f, "name", None) if hasattr(f, "write") else f
        assert target is None or pathlib.Path(target).parent == tmp_path, (
            f"write each temporary file beside the file it replaces, in {tmp_path}, so the rename is atomic: "
            f"torch.save wrote {saves[-1]} to {target}")
        return real_save(obj, f, *args, **kwargs)

    monkeypatch.setattr(train, "evaluate", fake_evaluate)
    monkeypatch.setattr(train, "train_epoch", recording_train_epoch)
    monkeypatch.setattr(torch, "save", recording_save)
    seeds = []
    real_loader = train.make_loader

    def recording_loader(*args, **kwargs):
        bound = inspect.signature(real_loader).bind(*args, **kwargs)
        bound.apply_defaults()
        if bound.arguments["shuffle"]:
            seeds.append(bound.arguments["seed"])
        return real_loader(*args, **kwargs)

    monkeypatch.setattr(train, "make_loader", recording_loader)
    synced = []
    real_fsync = train.os.fsync
    monkeypatch.setattr(train.os, "fsync", lambda fd: (synced.append(fd), real_fsync(fd))[1])
    model = small_model()
    history = fit(model, TRAIN_SET, VAL_SET, config(epochs=5, patience=2), tmp_path, log=lambda line: None)
    assert len(synced) >= 2 * len(saves), (
        "save best.pt with write_atomically, as last.pt is: each save syncs its file and the folder, so these "
        f"{len(saves)} saves make {2 * len(saves)} syncs; got {len(synced)}")
    assert seeds == [train.epoch_seed(0, e) for e in range(1, 5)], "a new shuffle each epoch, seeded from its number"
    assert math.isclose(history[0]["lr"], warmup_cosine(37, 5 * 37, 18, 0.05)), "the rate after the epoch's last step"
    assert [row["epoch"] for row in history] == [1, 2, 3, 4], "two epochs without a better loss after epoch 2: stop after 4"
    assert set(history[0]) >= {"epoch", "lr", "train_loss", "train_acc", "val_loss", "val_acc", "seconds"}
    assert [(row["train_loss"], row["train_acc"]) for row in history] == trained, (
        "each row's train_loss and train_acc are what that epoch's train_epoch returned")
    assert [(row["val_loss"], row["val_acc"]) for row in history] == evaluated[:4], (
        "each row's val_loss and val_acc are what that epoch's evaluate returned")
    assert all(torch.equal(seen[1][k], v) for k, v in model.state_dict().items()), (
        "fit ends holding epoch 2's weights, the best validation loss, not the last epoch's")
    assert saves == ["best.pt", "last.pt", "best.pt", "last.pt", "last.pt", "last.pt"], (
        "in an epoch with a new best, save best.pt first, then last.pt, so a crash between them can't leave a last.pt "
        f"whose stopper points at weights best.pt doesn't hold; the saves were {saves}")
    assert sorted(p.name for p in tmp_path.iterdir()) == ["best.pt", "last.pt"], (
        "no temporary file left behind: write best.pt as save_checkpoint writes last.pt, then rename it")
    last = torch.load(tmp_path / "last.pt", weights_only=True)
    assert last["epoch"] == 4
    assert last["scheduler"]["last_epoch"] == 4 * (1200 // 32), (
        "4 epochs of 37 full batches: the training loader drops the last partial batch")

    trained.clear()
    lines, loads = [], []
    real_load = torch.load

    def recording_load(*args, **kwargs):
        given = inspect.signature(real_load).bind(*args, **kwargs).arguments
        loads.append((str(given.get("map_location")), given.get("weights_only", True) is not False))
        return real_load(*args, **kwargs)

    monkeypatch.setattr(torch, "load", recording_load)
    again = small_model(seed=5)
    resumed = fit(again, TRAIN_SET, VAL_SET, config(epochs=5, patience=2), tmp_path, resume=True, log=lines.append)
    monkeypatch.setattr(torch, "load", real_load)
    assert set(loads) == {("cpu", True)}, (
        "load last.pt and best.pt alike with map_location=device and weights_only=True, so a run saved on a GPU loads "
        f"anywhere, and safely: got (map_location, weights_only) {loads}")
    assert trained == [], "the run had already stopped early: resuming it trains no more epochs"
    assert resumed == history, "resuming a finished run returns the history its last.pt saved"
    assert any("resumed after epoch 4" in line for line in lines), f"log `resumed after epoch 4`; the log was {lines}"
    assert all(torch.equal(seen[1][k], v) for k, v in again.state_dict().items()), (
        "resuming a finished run still ends holding the best epoch's weights, epoch 2's")

    def nan_evaluate(*args, **kwargs):
        seen.append(copy.deepcopy(inspect.signature(evaluate).bind(*args, **kwargs).arguments["model"].state_dict()))
        return math.nan, 0.0

    monkeypatch.setattr(train, "evaluate", nan_evaluate)
    model = small_model()
    history = fit(model, (TRAIN_SET[0][:256], TRAIN_SET[1][:256]), VAL_SET, config(epochs=2), tmp_path,
                  log=lambda line: None)
    assert [row["epoch"] for row in history] == [1, 2], "with patience None, a nan loss stops nothing: both epochs run"
    assert all(torch.equal(seen[-1][k], v) for k, v in model.state_dict().items()), (
        "no epoch of this run was a new best (every validation loss was nan), so it saved no best.pt: keep the last "
        "epoch's weights, and don't load the best.pt an older run left in the folder")


def test_resume_after_a_crash(tmp_path, monkeypatch):
    defaults = Config(mean=MEAN, std=STD)
    assert (defaults.epochs, defaults.batch_size, defaults.peak_lr, defaults.warmup_epochs, defaults.weight_decay,
            defaults.padding) == (15, 128, 0.1, 1.0, 5e-4, 4), "the complete Config's defaults, as the chapter gives them"
    assert len({train.epoch_seed(s, e) for s in range(3) for e in range(1, 16)}) == 45, (
        "every epoch of every seed gets its own seed")
    cfg = config(epochs=3, warmup_epochs=1)
    first, lines = small_model(), []
    fresh = fit(first, TRAIN_SET, VAL_SET, cfg, tmp_path / "fresh", resume=True, log=lines.append)
    assert [r["epoch"] for r in fresh] == [1, 2, 3] and not any("resumed" in line for line in lines), (
        "resume with no last.pt yet starts at epoch 1")
    must_raise(ValueError, lambda: fit(small_model(), TRAIN_SET, VAL_SET, config(epochs=5, warmup_epochs=1),
                                       tmp_path / "fresh", resume=True, log=lambda line: None),
               "resuming a run saved with 3 epochs, with 5: compare last.pt's config with dataclasses.asdict(config), "
               "and raise ValueError naming the fields that differ, so two schedules never mix")
    other = dataclasses.replace(cfg, peak_lr=cfg.peak_lr / 2, batch_size=cfg.batch_size // 2)
    with pytest.raises(ValueError) as refused:
        fit(small_model(), TRAIN_SET, VAL_SET, other, tmp_path / "fresh", resume=True, log=lambda line: None)
    assert "batch_size" in str(refused.value) and "peak_lr" in str(refused.value), (
        f"name every setting that differs, batch_size and peak_lr here: got {refused.value}")
    for field in dataclasses.fields(Config):
        value = getattr(cfg, field.name)
        new = ([v / 2 for v in value] if isinstance(value, list) else not value if isinstance(value, bool)
               else 9 if value is None else value + 1)
        with pytest.raises(ValueError) as refused:
            fit(small_model(), TRAIN_SET, VAL_SET, dataclasses.replace(cfg, **{field.name: new}), tmp_path / "fresh",
                resume=True, log=lambda line: None)
        assert field.name in str(refused.value), (
            f"compare every setting: {field.name} changed from {value} to {new}, and the error doesn't name it: {refused.value}")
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
    assert len(lines) >= 2, f"log a line for each epoch too: resuming for epoch 3 logged only {lines}"
    assert any("resumed after epoch 2" in line for line in lines), (
        f"log `resumed after epoch 2` when resuming from a last.pt saved after epoch 2; the log was {lines}")
    strip = lambda rows: [{k: v for k, v in r.items() if k != "seconds"} for r in rows]
    assert strip(history) == strip(expected), "the resumed run's history matches the straight run's, epoch for epoch"
    assert same_weights(straight, resumed), (
        "resuming after epoch 2 must give exactly the weights of a run that never stopped: restore the optimizer's "
        "momentum, the scheduler's step and the early stopper, and seed each epoch from its number")

    few = (TRAIN_SET[0][:128], TRAIN_SET[1][:128])
    ends = {}
    for name in ("unbroken", "broken"):
        script = iter([(0.5, 0.5), (0.9, 0.5), (0.4, 0.5)])  # epoch 2 is worse than epoch 1
        monkeypatch.setattr(train, "evaluate", lambda *args, **kwargs: next(script))
        ends[name] = small_model()
        if name == "broken":
            count["n"] = 0
            monkeypatch.setattr(train, "train_epoch", dies_in_epoch_3)
            with pytest.raises(KeyboardInterrupt):
                fit(ends[name], few, VAL_SET, cfg, tmp_path / name, log=lambda line: None)
            monkeypatch.setattr(train, "train_epoch", real)
            ends[name] = small_model(seed=99)
        fit(ends[name], few, VAL_SET, cfg, tmp_path / name, resume=True, log=lambda line: None)
    assert same_weights(ends["unbroken"], ends["broken"]), (
        "resume from last.pt's weights, epoch 2's, not from the best epoch's: they go with the momentum and the schedule "
        "last.pt saved. best.pt is only for the end of the run")

    def dies_at_once(*args, **kwargs):
        raise KeyboardInterrupt("the machine was taken away")

    monkeypatch.setattr(train, "train_epoch", dies_at_once)
    with pytest.raises(KeyboardInterrupt):  # a new run in a folder that holds a finished one
        fit(small_model(), few, VAL_SET, cfg, tmp_path / "unbroken", log=lambda line: None)
    monkeypatch.undo()
    lines = []
    fit(small_model(), few, VAL_SET, cfg, tmp_path / "unbroken", resume=True, log=lines.append)
    assert not any("resumed" in line for line in lines), (
        "without resume, delete the last.pt an older run left: this new run was killed in its first epoch, and resuming "
        f"it brought back the older run. The log was {lines}")

    best_saves, falling = [], iter([(0.9, 0.5), (0.8, 0.6), (0.7, 0.7)])  # each epoch a new best
    real_save = torch.save

    def dies_writing_the_second_best(obj, f, *args, **kwargs):
        if not is_checkpoint(obj):
            best_saves.append(1)
            if len(best_saves) == 2:
                write_half(f)
                raise OSError("disk full")
        return real_save(obj, f, *args, **kwargs)

    monkeypatch.setattr(torch, "save", dies_writing_the_second_best)
    monkeypatch.setattr(train, "evaluate", lambda *args, **kwargs: next(falling))
    must_raise(OSError, lambda: fit(small_model(), TRAIN_SET, VAL_SET, cfg, tmp_path / "full", log=lambda line: None),
               "epochs 1 and 2 are each a new best, and torch.save fails writing epoch 2's best.pt: fit must let that "
               "OSError through")
    monkeypatch.undo()
    try:
        best = torch.load(tmp_path / "full" / "best.pt", weights_only=True)
    except Exception as e:
        pytest.fail(f"a crash while best.pt was written left it unreadable ({e}): write a temporary file beside it, "
                    "then rename it over best.pt, as save_checkpoint does for last.pt")
    last = torch.load(tmp_path / "full" / "last.pt", weights_only=True)
    assert last["epoch"] == 1, (
        "save best.pt before last.pt: a crash while epoch 2's best.pt was written leaves last.pt at epoch 1")
    assert all(torch.equal(best[k], v) for k, v in last["model"].items()), "best.pt still holds epoch 1's weights"


def test_learns_the_made_up_images(tmp_path, monkeypatch):
    cfg = config(epochs=4, seed=3, momentum=0.8, weight_decay=1e-3, final_lr=0.004, warmup_epochs=0.7)
    runs, seeds = [], []
    real_train_epoch, real_loader = train.train_epoch, train.make_loader

    def recording_train_epoch(*args, **kwargs):
        given = inspect.signature(real_train_epoch).bind(*args, **kwargs).arguments
        runs.append((given["optimizer"], torch.initial_seed(), given["generator"].get_state()))
        return real_train_epoch(*args, **kwargs)

    def recording_loader(*args, **kwargs):
        bound = inspect.signature(real_loader).bind(*args, **kwargs)
        bound.apply_defaults()
        if bound.arguments["shuffle"]:
            seeds.append(bound.arguments["seed"])
        return real_loader(*args, **kwargs)

    monkeypatch.setattr(train, "train_epoch", recording_train_epoch)
    monkeypatch.setattr(train, "make_loader", recording_loader)
    model = small_model()
    history = fit(model, TRAIN_SET, VAL_SET, cfg, tmp_path / "runs" / "first", log=lambda line: None)
    assert (tmp_path / "runs" / "first" / "last.pt").exists(), "make checkpoint_dir, with any missing parents"
    want = [train.epoch_seed(3, e) for e in range(1, 5)]
    assert seeds == want, f"seed epoch e's shuffle with epoch_seed(config.seed, e): expected {want}, got {seeds}"
    assert [seed for _, seed, _ in runs] == want, (
        "call torch.manual_seed(epoch_seed(config.seed, e)) before each epoch, for dropout: "
        f"expected {want}, got {[seed for _, seed, _ in runs]}")
    fresh = [torch.Generator().manual_seed(s + 1).get_state() for s in want]
    assert all(torch.equal(state, start) for (_, _, state), start in zip(runs, fresh)), (
        "augment each epoch with a new torch.Generator().manual_seed(seed + 1)")
    decay, no_decay = runs[0][0].param_groups
    assert decay["weight_decay"] == 1e-3 and no_decay["weight_decay"] == 0, (
        "make_optimizer with config.weight_decay: the decay group gets it, the other group 0")
    assert all(g["momentum"] == 0.8 for g in runs[0][0].param_groups), "make_optimizer with config.momentum"
    assert math.isclose(history[0]["lr"], warmup_cosine(37, 4 * 37, 25, 0.05, 0.004)), (
        "the schedule warms up for int(0.7 * 37) = 25 steps and decays to config.final_lr")
    assert math.isclose(history[-1]["lr"], 0.004), (
        f"the schedule ends at config.final_lr, 0.004, got {history[-1]['lr']}")
    assert history[-1]["train_loss"] < history[0]["train_loss"]
    _, clean_acc = evaluate(model, make_loader(VAL[0], VAL[2], 256), "cpu", config())
    assert clean_acc >= 0.95, f"the clean labels of the made-up images should be easy: got {clean_acc:.3f}"
