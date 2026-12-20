# Sandbox only: the MLX LoRA recipe (mlx_lm.lora's defaults, --mask-prompt) run with Hugging Face PEFT
# on the CPU. LoRA on every linear layer of the last N blocks, rank 8, scale 20 (PEFT alpha = 160),
# Adam, a constant learning rate, batches of 4, the loss on the answer's tokens only.
# python train.py --model DIR --data DIR --out DIR --iters N [--lr 1e-5] [--resume]
import argparse, json, math, os, random, time
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer
from peft import LoraConfig, get_peft_model, PeftModel

p = argparse.ArgumentParser()
p.add_argument('--model', required=True); p.add_argument('--data', required=True); p.add_argument('--out', required=True)
p.add_argument('--iters', type=int, required=True); p.add_argument('--batch-size', type=int, default=4)
p.add_argument('--lr', type=float, default=1e-5); p.add_argument('--rank', type=int, default=8); p.add_argument('--scale', type=float, default=20.0)
p.add_argument('--num-layers', type=int, default=16); p.add_argument('--save-every', type=int, default=100); p.add_argument('--eval-every', type=int, default=100)
p.add_argument('--val-batches', type=int, default=25); p.add_argument('--threads', type=int, default=4); p.add_argument('--resume', action='store_true')
a = p.parse_args()
torch.set_num_threads(a.threads)
torch.manual_seed(0)
os.makedirs(a.out, exist_ok=True)
log = open(os.path.join(a.out, 'log.jsonl'), 'a')
def say(**kw):
    kw['at'] = time.strftime('%H:%M:%S'); line = json.dumps(kw); print(line, flush=True); log.write(line + '\n'); log.flush()

tok = AutoTokenizer.from_pretrained(a.model)
def encode(ex):
    msgs = ex['messages']
    full = tok.apply_chat_template(msgs, tokenize=True, return_dict=True)['input_ids']
    prompt = tok.apply_chat_template(msgs[:-1], tokenize=True, add_generation_prompt=True, return_dict=True)['input_ids']
    assert full[:len(prompt)] == prompt, 'the prompt is not a prefix of the whole conversation'
    return full, len(prompt)
def load(name):
    with open(os.path.join(a.data, name)) as f: return [encode(json.loads(l)) for l in f if l.strip()]
train, valid = load('train.jsonl'), load('valid.jsonl')
say(event='data', train=len(train), valid=len(valid), train_tokens=sum(len(x) for x, _ in train))

model = AutoModelForCausalLM.from_pretrained(a.model, torch_dtype=torch.bfloat16)
n_layers = model.config.num_hidden_layers
targets = ['q_proj', 'k_proj', 'v_proj', 'o_proj', 'gate_proj', 'up_proj', 'down_proj']
cfg = LoraConfig(r=a.rank, lora_alpha=a.scale * a.rank, lora_dropout=0.0, target_modules=targets,
                 layers_to_transform=list(range(n_layers - a.num_layers, n_layers)), task_type='CAUSAL_LM')
start = 0
state_file = os.path.join(a.out, 'state.pt')
if a.resume and os.path.exists(os.path.join(a.out, 'adapter_config.json')):
    model = PeftModel.from_pretrained(model, a.out, is_trainable=True)
    start = torch.load(state_file)['step']
else:
    model = get_peft_model(model, cfg)
trainable = sum(p.numel() for p in model.parameters() if p.requires_grad)
total = sum(p.numel() for p in model.parameters())
say(event='model', layers=n_layers, trainable=trainable, total=total)
for prm in model.parameters():
    if prm.requires_grad: prm.data = prm.data.float()
opt = torch.optim.Adam([q for q in model.parameters() if q.requires_grad], lr=a.lr)
if a.resume and os.path.exists(state_file): opt.load_state_dict(torch.load(state_file)['opt'])

def batch(items):
    n = max(len(x) for x, _ in items)
    ids = torch.full((len(items), n), tok.pad_token_id or 0); labels = torch.full((len(items), n), -100); mask = torch.zeros((len(items), n), dtype=torch.long)
    for i, (x, plen) in enumerate(items):
        ids[i, :len(x)] = torch.tensor(x); mask[i, :len(x)] = 1
        labels[i, plen:len(x)] = torch.tensor(x[plen:])
    return ids, mask, labels

def loss_of(items):
    ids, mask, labels = batch(items)
    with torch.autocast('cpu', dtype=torch.bfloat16):
        out = model(input_ids=ids, attention_mask=mask)
    logits = out.logits.float()[:, :-1]
    target = labels[:, 1:]
    n = (target != -100).sum()
    return torch.nn.functional.cross_entropy(logits.reshape(-1, logits.size(-1)), target.reshape(-1), ignore_index=-100, reduction='sum') / n, int(mask.sum())

def val_loss():
    model.eval(); total = 0; count = 0
    with torch.no_grad():
        for i in range(0, min(len(valid), a.val_batches * a.batch_size), a.batch_size):
            l, _ = loss_of(valid[i:i + a.batch_size]); total += l.item(); count += 1
    model.train(); return total / max(count, 1)

rng = random.Random(0)
order = []
for epoch in range(math.ceil((a.iters * a.batch_size) / len(train)) + 1):
    idx = list(range(len(train))); rng.shuffle(idx); order += idx
if start == 0: say(event='eval', step=0, val_loss=val_loss())
model.train()
t0 = time.time(); toks = 0; losses = []
for step in range(start + 1, a.iters + 1):
    items = [train[j] for j in order[(step - 1) * a.batch_size: step * a.batch_size]]
    loss, n = loss_of(items)
    loss.backward(); opt.step(); opt.zero_grad()
    toks += n; losses.append(loss.item())
    if step % 10 == 0:
        say(event='train', step=step, loss=sum(losses) / len(losses), tokens_per_s=round(toks / (time.time() - t0), 1)); losses = []
    if step % a.eval_every == 0 or step == a.iters: say(event='eval', step=step, val_loss=val_loss())
    if step % a.save_every == 0 or step == a.iters:
        model.save_pretrained(a.out); torch.save({'step': step, 'opt': opt.state_dict()}, state_file); say(event='saved', step=step)
