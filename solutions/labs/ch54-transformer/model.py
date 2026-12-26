"""Chapter 54's tiny decoder-only transformer in PyTorch, with a KV cache for generation."""

import math

import torch
import torch.nn.functional as F
from torch import nn

from attention import sinusoidal_positions
from sampling import sample, seeded_random


class KVCache:
    """The keys and values each layer has computed so far, so generation computes only the new
    token's. Complete. layers[i] is a dict with "k" and "v", each None or (B, n_head, T, D)."""

    def __init__(self, n_layer):
        self.layers = [{"k": None, "v": None} for _ in range(n_layer)]

    @property
    def length(self):
        """How many positions are cached."""
        k = self.layers[0]["k"]
        return 0 if k is None else k.shape[2]


class CausalSelfAttention(nn.Module):
    """Multi-head causal self-attention, as attention.py's, with learned biases and dropout."""

    def __init__(self, n_embd, n_head, dropout=0.0):
        super().__init__()
        if n_embd % n_head:
            raise ValueError(f"{n_head} heads don't divide {n_embd} features")
        self.n_head, self.dropout = n_head, dropout
        self.qkv = nn.Linear(n_embd, 3 * n_embd)
        self.proj = nn.Linear(n_embd, n_embd)
        self.drop = nn.Dropout(dropout)

    def forward(self, x, cache=None):
        """x is (B, T, C); returns (B, T, C).

        q, k, v = self.qkv(x) split into its three C-wide parts, each reshaped to heads: (B, n_head,
        T, C // n_head). Without a cache, run F.scaled_dot_product_attention with is_causal=True.
        With one (this layer's dict, as in KVCache.layers), put the cached keys and values in front
        of the new ones (torch.cat on the positions axis), store the result back in the dict, and
        let new token t, at position cache length + t, see every key up to and including its own: a
        boolean attn_mask of shape (T, past + T), made on x's device, True where it may look. Use
        dropout_p=self.dropout only in training. Merge the heads back to (B, T, C), then apply
        self.proj and self.drop.
        """
        B, T, C = x.shape
        q, k, v = self.qkv(x).split(C, dim=2)
        q, k, v = (t.view(B, T, self.n_head, C // self.n_head).transpose(1, 2) for t in (q, k, v))
        p = self.dropout if self.training else 0.0
        if cache is None:
            y = F.scaled_dot_product_attention(q, k, v, is_causal=True, dropout_p=p)
        else:
            past = 0 if cache["k"] is None else cache["k"].shape[2]
            if past:
                k = torch.cat([cache["k"], k], dim=2)
                v = torch.cat([cache["v"], v], dim=2)
            cache["k"], cache["v"] = k, v
            mask = torch.ones(T, past + T, dtype=torch.bool, device=x.device).tril(diagonal=past)
            y = F.scaled_dot_product_attention(q, k, v, attn_mask=mask, dropout_p=p)
        y = y.transpose(1, 2).reshape(B, T, C)
        return self.drop(self.proj(y))


class MLP(nn.Module):
    """The feed-forward part of a block: widen to 4C, GELU, back to C, dropout. Complete."""

    def __init__(self, n_embd, dropout=0.0):
        super().__init__()
        self.fc = nn.Linear(n_embd, 4 * n_embd)
        self.proj = nn.Linear(4 * n_embd, n_embd)
        self.drop = nn.Dropout(dropout)

    def forward(self, x):
        return self.drop(self.proj(F.gelu(self.fc(x))))


class Block(nn.Module):
    """One transformer block, with the normalization before each part ("pre-norm", as GPT-2 and most
    models since): attention, then the MLP, each added back to its input."""

    def __init__(self, n_embd, n_head, dropout=0.0):
        super().__init__()
        self.ln1 = nn.LayerNorm(n_embd)
        self.attn = CausalSelfAttention(n_embd, n_head, dropout)
        self.ln2 = nn.LayerNorm(n_embd)
        self.mlp = MLP(n_embd, dropout)

    def forward(self, x, cache=None):
        """x = x + attn(ln1(x)), passing cache to attn; then x = x + mlp(ln2(x)). Returns x.

        The additions are the residual connections Chapter 52 named: each part adds a change to x
        instead of replacing it, so the gradient has a direct path from the loss to every layer.
        """
        x = x + self.attn(self.ln1(x), cache)
        return x + self.mlp(self.ln2(x))


class TinyGPT(nn.Module):
    """A decoder-only transformer: token embeddings plus position vectors, n_layer Blocks, a final
    layer norm, and a linear layer to one logit per token in the vocabulary.

    positions is "learned" (an nn.Embedding of block_size rows), "sinusoidal" (attention.py's fixed
    vectors divided by sqrt(n_embd), a buffer, not trained) or "none". The division keeps the original
    transformer's balance between token and position (it multiplied the embeddings by sqrt(n_embd)
    instead): the raw table's numbers reach 1, and token embeddings start near 0.02, so without it
    the positions drown the tokens. The output layer shares its weights with the token
    embeddings ("weight tying", as GPT-2 and Gemma do). Weights start from a normal distribution with
    standard deviation 0.02, and biases at 0, so the first predictions are close to uniform.
    """

    def __init__(self, vocab_size, block_size=128, n_layer=4, n_head=4, n_embd=128, dropout=0.0,
                 positions="learned"):
        super().__init__()
        self.block_size, self.n_layer = block_size, n_layer
        self.tok = nn.Embedding(vocab_size, n_embd)
        self.positions = positions
        if positions == "learned":
            self.pos = nn.Embedding(block_size, n_embd)
        elif positions == "sinusoidal":
            table = sinusoidal_positions(block_size, n_embd) / math.sqrt(n_embd)
            self.register_buffer("pos_table", torch.tensor(table, dtype=torch.float32), persistent=False)
        elif positions != "none":
            raise ValueError(f"positions must be learned, sinusoidal or none, not {positions!r}")
        self.drop = nn.Dropout(dropout)
        self.blocks = nn.ModuleList(Block(n_embd, n_head, dropout) for _ in range(n_layer))
        self.ln_f = nn.LayerNorm(n_embd)
        self.head = nn.Linear(n_embd, vocab_size, bias=False)
        self.head.weight = self.tok.weight
        for m in self.modules():
            if isinstance(m, (nn.Linear, nn.Embedding)):
                nn.init.normal_(m.weight, std=0.02)
                if getattr(m, "bias", None) is not None:
                    nn.init.zeros_(m.bias)

    def position_vectors(self, start, T, device):
        """The position vectors for positions start to start + T - 1, (T, C), or None. Complete."""
        if self.positions == "learned":
            return self.pos(torch.arange(start, start + T, device=device))
        if self.positions == "sinusoidal":
            return self.pos_table[start:start + T]
        return None

    def forward(self, idx, targets=None, cache=None):
        """idx is (B, T) token ids; returns (logits, loss): logits (B, T, vocab), and loss, the mean
        cross-entropy against targets (B, T), or None without targets.

        The first token's position is cache.length with a KVCache, else 0. Raise ValueError if the
        positions would pass block_size. x = token embeddings + position_vectors (when not None),
        then dropout; then each block, given its layer's dict from cache.layers when there's a
        cache; then ln_f and head.
        """
        B, T = idx.shape
        start = cache.length if cache is not None else 0
        if start + T > self.block_size:
            raise ValueError(f"positions {start} to {start + T - 1} pass the block size, {self.block_size}")
        x = self.tok(idx)
        pos = self.position_vectors(start, T, idx.device)
        if pos is not None:
            x = x + pos
        x = self.drop(x)
        for i, block in enumerate(self.blocks):
            x = block(x, cache.layers[i] if cache is not None else None)
        logits = self.head(self.ln_f(x))
        loss = None
        if targets is not None:
            loss = F.cross_entropy(logits.reshape(-1, logits.shape[-1]), targets.reshape(-1))
        return logits, loss


@torch.no_grad()
def generate(model, prompt, max_new_tokens, temperature=1.0, top_k=0, top_p=1.0, seed=0, use_cache=True):
    """Extends prompt, a list of token ids, by max_new_tokens tokens; returns the whole list.

    Use evaluation mode, and put the model back in the mode it was in at the end. Draw with
    sampling.sample from one seeded_random(seed). Each step needs the logits of the last position,
    with the context cut to the last block_size tokens, in a tensor on the model's device,
    next(model.parameters()).device. Without the cache, run the model on that whole context every
    step. With it, run the model on the whole context once into a new KVCache, then on just the
    newest token, while the sequence still fits in block_size; once it doesn't, every step's context
    starts at a new place, so its positions all change, and each step must start a new cache from
    the cut context. Both ways choose exactly the same tokens.
    """
    was_training = model.training
    model.eval()
    random = seeded_random(seed)
    device = next(model.parameters()).device
    ids, cache, B = list(prompt), None, model.block_size
    for _ in range(max_new_tokens):
        if use_cache and cache is not None and cache.length == len(ids) - 1 and len(ids) <= B:
            logits, _ = model(torch.tensor([ids[-1:]], device=device), cache=cache)
        else:
            cache = KVCache(model.n_layer) if use_cache else None
            logits, _ = model(torch.tensor([ids[-B:]], device=device), cache=cache)
        ids.append(sample(logits[0, -1].tolist(), temperature, top_k, top_p, random))
    model.train(was_training)
    return ids
