# 52 · Neural networks from scratch

A neural network is layers of weighted sums with a bend between them, and training it is Chapter 49's gradient descent, with every gradient found by one mechanical walk backward through the computation. You'll build that walk, automatic differentiation, twice, on single numbers and then on whole arrays, train a network to read handwritten digits with it, and check every gradient against PyTorch's.

## You already know the other end

| On the frontend | In a neural network |
| --- | --- |
| A computed value in a reactive framework, which knows the values it was derived from | A node in the computation graph, which remembers its inputs and the operation that combined them |
| A bundler ordering modules so each comes after what it imports | A topological sort: every value after the values it was computed from |
| An event bubbling from its target up through every ancestor | A gradient flowing from the loss back through every value that led to it, adding up where paths meet |
| A CSS transform chain, `scale()` then `rotate()` then `translate()` | Layers composed: each one's output is the next one's input |
| A `Float32Array` of an image's pixels | A *tensor*, an array with any number of axes: 32 digits of 8 by 8 pixels, each laid out as a row of 64 numbers, have shape (32, 64) |
| A benchmark against a trusted library | Every gradient checked against PyTorch's |

## Neurons and layers

A *neuron* computes a weighted sum of its inputs plus a bias, then passes it through an *activation*, a simple bend such as ReLU (*rectified linear unit*), `max(0, x)`, which keeps positive numbers and turns negative ones into 0. A *layer* is many neurons reading the same inputs, which is one matrix product: for a batch `X` of shape (n, inputs) and weights `W` of shape (inputs, outputs), the layer computes `X @ W + b`. A *multilayer perceptron* (MLP) stacks layers, with an activation between each pair.

The activation is what makes depth worth anything. A layer with no activation is a *linear layer*. Two in a row are still one linear layer, `(X @ W1) @ W2 = X @ (W1 @ W2)`, as multiplying by 2 and then by 3 is multiplying by 6. So without a bend, a hundred layers can only draw a straight *boundary*, the line where a classifier's answer changes from one class to another. With ReLU between them, each layer can fold the space, and the network can fit curves and corners. To fold is to make different inputs land on the same output. Add two neurons, `relu(x)` and `relu(-x)`, and both -3 and 3 come out as 3: the number line, folded at 0. A next layer that cuts that result once, at 2, has cut the original twice, at -2 and at 2.

The picture shows it on the smallest case: one input, one *hidden layer* (a layer between the input and the output) and a curve to copy. The output adds up the hidden layer's neurons, each times an output weight of its own. Add **Neurons**, and the output follows the curve more closely: each setting has one more bend than the last, and spreads them out again. Then choose **ReLU off**: the same weights collapse into one straight line, as `X @ (W1 @ W2)` says.

![Each ReLU adds one bend; without them, any number of neurons draws a straight line](../images/ch52-relu-bends.png)

*[Click here to play with this interaction](../assets/ch52-relu-bends/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#7d2028f2-fc36).*

| Activation | Formula | Pros | Cons |
| --- | --- | --- | --- |
| ReLU | `max(0, x)` | Cheap; its slope is 1 wherever it's active, so gradients pass through deep networks; the default | A neuron whose input is always negative never learns again (a "dead" ReLU) |
| tanh | `tanh(x)`, the *hyperbolic tangent*: an S-shaped curve from -1 to 1 | Smooth; centered on 0 | Flat at both ends, where its slope is near 0, so gradients fade |
| Sigmoid | `1 / (1 + exp(-x))`, from 0 to 1 | A probability; Chapter 50's last step | As tanh, and not centered on 0; rare between layers, though common as a *gate*, a number from 0 to 1 that multiplies another to let part of it through (in LSTMs, an older kind of network for sequences, and in SiLU, `x * sigmoid(x)`) |
| GELU (Gaussian error linear unit) | `x` times the chance that a random draw from a *standard normal*, the bell curve with mean 0 and spread 1, is below `x` | Smooth ReLU; what transformers use, Gemma in a gated form (GeGLU: one layer's GELU outputs multiply a second layer's) | A little more arithmetic |

## The chain rule as a graph

To train, you need the loss's gradient with respect to every weight. Working it out by hand, as Chapter 49 did for a line, doesn't scale to a network. *Automatic differentiation* does it mechanically. As the *forward pass*, the computation from the inputs to the loss, produces each value, it records the operation and its inputs, building a *computation graph*. The backward pass then walks the graph from the loss to the inputs, applying the chain rule at each node. An input's gradient is the output's gradient times the operation's *local* derivative, which each operation knows about itself: for `a * b`, the local derivative with respect to `a` is `b`.

The picture writes the gradient of L with respect to x as ∂L/∂x: how fast L changes when x alone moves a little. It calls a local derivative a *local slope*. Press **Back** until you reach the forward pass, then **Next**: each step needs only the gradient arriving from its right and its own local slope.

![Forward computes values; backward sends each gradient back by the chain rule](../images/ch52-graph.png)

*[Click here to play with this interaction](../assets/ch52-graph/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#7d2028f2-fc36).*

Two rules make it correct. First, order: a value may pass its gradient on only after every value made from it has added its share, so the walk goes in reverse *topological order*, the order a bundler uses for modules, reversed. Second, accumulation: a value used twice, such as `a` in `a * a`, gets gradient from both uses, so each operation adds to its inputs' gradients with `+=`, never `=`. The `+=` also adds across calls of `backward`, which suits a weight: its gradients from two losses should add up. But a value inside the graph would pass its old gradient on a second time. So `backward` first sets the gradient of every value an operation made back to 0, and only the values you made yourself, such as weights, keep adding, as in PyTorch. The lab's `Value` does this for single numbers, in about 100 lines; it's the idea behind Andrej Karpathy's micrograd, written from scratch.

In the picture, c is used twice: L multiplies it by d, and d was made from it. **c goes too early** breaks the first rule, and **= instead of +=** breaks the second. Neither raises an error, and x's gradient comes out 21 or 18 instead of 39.

![A value used twice adds both gradients, then passes them on](../images/ch52-used-twice.png)

*[Click here to play with this interaction](../assets/ch52-used-twice/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#7d2028f2-fc36).*

Walking backward from the output like this is *reverse mode*: one backward pass gives the gradient of one output with respect to every input. *Forward mode* carries derivatives along with values. It follows how everything changes when one input moves, so it needs a pass per input. A network has one loss and millions of weights, so reverse mode wins by a factor of millions. Its price is memory. The backward pass needs values from the forward pass, such as `b` for `a * b`, so they're kept until it has used them. That's one reason training a model takes more memory than running it. Backpropagation is reverse-mode automatic differentiation applied to a network.

## From numbers to arrays

A `Value` per number is far too slow for a network. The scalars experiment pushed one 8-by-8 digit through a 64-32-10 network both ways (64 inputs, one per pixel; a hidden layer of 32 neurons; 10 outputs, one per digit):

| Engine | Work | Nodes in the graph | Seconds |
| --- | --- | --- | --- |
| `Value`, one per number | 1 image, forward and backward | 7,289 | 0.099 to 0.116 |
| `Tensor`, one per array | 32 images, forward and backward | 11 | 0.00015 to 0.00026 |

Per image, one `Value` per number was 14,000 to 21,000 times slower, over five runs. The lab's `Tensor` keeps the same graph, with one node per array operation, and lets NumPy do the arithmetic. Each operation's backward rule becomes a matrix rule:

```python
out = A @ B          # (n, d) @ (d, k) gives (n, k)
dA = dout @ B.T      # (n, k) @ (k, d): A's shape
dB = A.T @ dout      # (d, n) @ (n, k): B's shape
```

To see where the first rule comes from, follow one number of `A`, in row i and column j. The product multiplies it by each number in row j of `B`, and adds the results into row i of `out`. By the chain rule, its gradient is each number in row i of `dout` times its partner in row j of `B`, all added up, and `dout @ B.T` does that for every i and j at once.

Each gradient has the shape of its input, which is the easiest way to remember where the transposes go. Broadcasting adds one more rule. Adding a bias of shape (k,) to a batch of shape (n, k) uses the bias once per row, so its gradient is the output's gradient summed over the rows: the lab's `unbroadcast` sums a gradient back down to its input's shape. The loss is Chapter 49's cross-entropy, written as a single, *fused* operation whose backward rule is `(softmax - one_hot) / n`: faster than building it from `exp`, `sum` and `log`, and stable for any logits.

## Training a network

The lab's `MLP` stacks `Linear` layers with ReLU between them, and `train` is Chapter 49's loop: shuffle each epoch, cut mini-batches, zero the gradients, compute the loss, call `backward()`, and step every weight against its gradient. The zeroing is new: `backward()` adds to each weight's gradient, so without it, every step would still count the batches before. The data is scikit-learn's handwritten digits, 1,797 images of 8 by 8 pixels from 0 to 16, bundled with the library: 1,400 to train, 397 to test. The lab divides every pixel by 16, so inputs run from 0 to 1.

The train experiment ran a 64-64-10 network with the lab's engine and with a PyTorch copy that started from the same weights and saw the same batches:

| Epoch | Our loss | PyTorch's loss | Our training accuracy | Our test accuracy | PyTorch's test accuracy |
| --- | --- | --- | --- | --- | --- |
| 1 | 1.7149 | 1.7149 | 0.824 | 0.834 | 0.834 |
| 2 | 0.8632 | 0.8632 | 0.884 | 0.887 | 0.887 |
| 5 | 0.3126 | 0.3126 | 0.943 | 0.947 | 0.947 |
| 10 | 0.1723 | 0.1723 | 0.966 | 0.972 | 0.972 |
| 20 | 0.1022 | 0.1022 | 0.982 | 0.972 | 0.972 |

The two agreed to every digit shown, because they compute the same thing. On this tiny network, the lab's engine took 0.17 to 0.24 seconds for 20 epochs, and PyTorch 0.61 to 0.71 on the sandbox's 4 cores, or 0.24 to 0.26 on one thread, over three runs each. Each PyTorch operation carries a fixed overhead, which a few small matrices can't hide, and its threads cost more than they save. (In PyTorch, an *optimizer* is the object that steps the weights, as the lab's `sgd_step` does. The timing leaves out making the first one, which takes about 1.1 seconds, because it loads PyTorch's compiler.) On a network a thousand times larger, or on a GPU, PyTorch's tuned *kernels*, its compiled routines for each operation on each kind of chip, win by far more than that.

| Tool | Example | Pros | Cons |
| --- | --- | --- | --- |
| Your own engine | The lab's `Tensor` | You know every line; nothing hidden | A handful of operations; CPU only; slow on big models |
| PyTorch | `torch.nn`, `loss.backward()` | The research and industry default; GPUs, Apple's included (through MPS, Metal Performance Shaders); every layer and optimizer | A large install; runs each operation as it's called (eager) by default, though `torch.compile` speeds it up |
| JAX | `jax.grad(loss)(params)` | Gradients of plain functions; compiles for GPUs and for TPUs, Google's machine-learning chips | Functional style (no object holds the weights: a function takes them and returns new ones) takes adjusting; smaller ecosystem |
| TensorFlow.js or ONNX Runtime Web | A model running in the browser | Inference on the user's device, no server | Training there is limited; models must be small |

## Starting weights and the learning rate

Where training starts matters as much as how it steps. The init experiment trained a 64-64-64-10 network three times, changing only the starting weights (He is Kaiming He, first author of the 2015 paper that proposed the last row's spread):

| Starting weights | Loss, epoch 1 | Loss, epoch 15 | Test accuracy |
| --- | --- | --- | --- |
| All zeros | 2.304 | 2.303 | 0.093 |
| Tiny: spread 0.01 | 2.303 | 2.298 | 0.249 |
| He: spread `sqrt(2 / inputs)` | 1.633 | 0.068 | 0.975 |

A loss of 2.303 is `log(10)`: by Chapter 49's `log(k)`, the loss of giving each of ten classes the same chance. All zeros never learned: every hidden neuron computes the same thing, so every one gets the same gradient, and with ReLU at 0 that gradient is 0. They stay identical forever, so random starts are needed to break the symmetry. Tiny weights broke it but crawled: each layer shrinks the signal, so little reaches the output and little gradient comes back. *He initialization* draws each layer's weights with spread `sqrt(2 / inputs)`, which keeps a ReLU layer's outputs about as large as its inputs. Adding up n random terms gives a spread about `sqrt(n)` times one term's, so weights of spread `sqrt(1 / n)` would cancel that growth. ReLU then turns about half the sums into 0, which halves their average square, and the 2 makes up for it. For 64 inputs that's 0.177, nearly 18 times the tiny row's 0.01.

For tanh, *Xavier initialization* (after Xavier Glorot), `sqrt(2 / (inputs + outputs))`, does the same, as does LeCun's `sqrt(1 / inputs)`, which the depth table uses.

The depth experiment measured why, on a 10-layer network before any training. Its first two columns of numbers are the spread of a layer's outputs, going forward. The last two are the size of the loss's gradient with respect to those outputs, coming back: the square root of the sum of its squares. Read `1.9e-1` as 0.19, and `1.2e-4` as 0.00012:

| Activation and starting spread | Output spread, layer 1 | Layer 9 | Gradient, layer 1 | Layer 9 |
| --- | --- | --- | --- | --- |
| tanh, 0.05 | 1.9e-1 | 1.2e-4 | 1.5e-5 | 2.4e-2 |
| tanh, `sqrt(1 / inputs)` | 4.1e-1 | 2.0e-1 | 3.1e-2 | 6.1e-2 |
| ReLU, 0.05 | 1.2e-1 | 2.6e-6 | 8.2e-7 | 2.4e-2 |
| ReLU, `sqrt(2 / inputs)` (He) | 4.1e-1 | 2.2e-1 | 7.3e-2 | 8.7e-2 |

With a fixed small spread, the outputs shrank a thousandfold or more by layer 9, and the gradient reaching layer 1 was 1,600 to 30,000 times smaller than at layer 9: the *vanishing gradient*, which makes early layers learn last, or never. The chain rule multiplies in one factor per layer, so factors below 1 shrink the gradient toward 0. Factors above 1 do the opposite: weights that start too large give an *exploding gradient*, which Chapter 49's clipping guards against. Scaled starts kept both steady. Very deep networks add more help: normalization layers that rescale each layer's outputs, and *residual connections*, which add a layer's input to its output so the gradient has a path around it. Chapter 54's transformer uses both.

The picture draws the table's two ReLU rows at each of the nine hidden layers. Read its right half from layer 9 back to layer 1, the way the gradient travels: with a spread of 0.05, each layer passes on less than a third of it, and eight such cuts leave the first almost nothing: at 0.28 a layer, about 1 part in 26,000.

![With small starting weights, the first layer hears almost nothing](../images/ch52-fading-signal.png)

The learning rate still has Chapter 49's edge. The rates experiment trained a 64-64-10 network for 15 epochs at each rate:

| Learning rate | Loss, epoch 1 | Loss, epoch 15 | Test accuracy |
| --- | --- | --- | --- |
| 0.001 | 2.448 | 2.083 | 0.292 |
| 0.01 | 2.302 | 0.833 | 0.899 |
| 0.1 | 1.712 | 0.131 | 0.977 |
| 0.5 | 0.970 | 0.034 | 0.975 |
| 2.0 | 2.590 | 2.320 | 0.093 |
| 5.0 | 5.018 | 2.352 | 0.096 |

Too small crawls; too large lands at chance, 10% for ten digits. The big steps killed the ReLUs. One oversized step can leave a neuron with weights and a bias that make its sum negative for every image. Its output is then always 0, and so is its slope, so no gradient comes back to repair it. After training at 2.0, no hidden neuron *fired* (gave an output above 0) on any training image (one of the 64 fired on two test images), and at 5.0 none fired at all, so no gradient could reach the first layer again.

## In production

- **Numbers have fewer digits.** The lab uses float64 so its gradients match PyTorch's to 12 places. Real training uses float32, and often 16-bit floats for speed and memory. The bfloat16 format keeps float32's range but only 2 or 3 significant digits, so small updates round away: 1 plus 0.001 is still 1. So *mixed precision* does the heavy arithmetic in 16 bits, and adds the updates to a float32 copy of the weights. The float16 format keeps more digits but a small range, so gradients below about 0.00000003 become 0. *Loss scaling* saves them: multiply the loss by a number such as 1,024, which multiplies every gradient by it too, then divide it out before the step. Scale too far and the opposite happens: float16 stops at 65,504, a larger number becomes infinity, and arithmetic on infinities soon gives `nan`. A loss of `nan` is the usual symptom, so training jobs check for it every step, where Chapter 49's `Diverged` checked after every epoch.
- **Runs aren't exactly repeatable on GPUs.** Some GPU operations add in a different order each time, so the same seed gives slightly different weights. Order matters because every addition rounds, in JavaScript too: `(0.1 + 0.2) + 0.3` is 0.6000000000000001, and `0.1 + (0.2 + 0.3)` is 0.6. Record seeds and versions anyway, and judge changes by more than one run.
- **Checkpoints.** Save the weights, the optimizer's state (such as Adam's running averages) and the data position (which batch comes next) every so often. Then a crash or a *preempted* machine, one rented cheaply that the cloud can take back at any time, costs minutes, not days.
- **Serving.** A trained MLP is a few matrix products. Export it to a portable format (ONNX), or ship the weights as JSON and run the forward pass anywhere, including the browser (Hard problem 5); Chapter 55 serves one from a small Python service, and from Node as a Hard problem.
- **Monitoring.** Watch the inputs' distribution, as Chapter 51 said for trees, and the outputs' confidence: a digit model shown photographs will still answer, confidently and wrongly. Softmax always shares out a total of 1 among the ten digits, so it can't say "none of these".

## What the lab builds

The lab is `labs/ch52-autograd/`, in Python with NumPy, scikit-learn (for its digits) and PyTorch (to check your gradients). You write a `Value` with its operations and backward pass, a `Tensor` with broadcasting, matrix products and a fused cross-entropy, then layers, a network and its training loop; five experiments print this chapter's tables. It's two weeks, 12 to 16 hours: Steps 1 and 2 in the first, and Steps 3 to 5 and a Hard problem in the second.

## Read alongside

**Core, this week:**

- **Andrej Karpathy:** [The spelled-out intro to neural networks and backpropagation: building micrograd](https://www.youtube.com/watch?v=VMj-3S1tku0), the video this lab's first step parallels, from his [Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html) series.
- **3Blue1Brown:** [But what is a neural network?](https://www.youtube.com/watch?v=aircAruvnKk), [Backpropagation, intuitively](https://www.youtube.com/watch?v=Ilg3gGewQ5U) and [Backpropagation calculus](https://www.youtube.com/watch?v=tIeHLnjs5U8).
- **Google's Machine Learning Crash Course:** [Neural networks](https://developers.google.com/machine-learning/crash-course/neural-networks), with [Activation functions](https://developers.google.com/machine-learning/crash-course/neural-networks/activation-functions) and [Training using backpropagation](https://developers.google.com/machine-learning/crash-course/neural-networks/backpropagation).
- **AlgoMaster:** the animations of a [Neural Network](https://algomaster.io/animations/ai-ml/ml-neural-network), [Backpropagation](https://algomaster.io/animations/ai-ml/ml-backpropagation), [Activation Functions](https://algomaster.io/animations/ai-ml/ml-activation-functions) and the [Vanishing Gradient](https://algomaster.io/animations/ai-ml/ml-vanishing-gradient).

**Go deeper:**

- **PyTorch:** [A Gentle Introduction to torch.autograd](https://docs.pytorch.org/tutorials/beginner/blitz/autograd_tutorial.html) and [Autograd mechanics](https://docs.pytorch.org/docs/stable/notes/autograd.html); and uv's guide, [Using uv with PyTorch](https://docs.astral.sh/uv/guides/integration/pytorch/).
- **Karpathy:** [Building makemore Part 4: Becoming a Backprop Ninja](https://www.youtube.com/watch?v=q8SA3rM6ckI), which writes a network's backward pass by hand (Hard problem 4).
- **Stanford's CS231n notes:** [Backpropagation, intuitions](https://cs231n.github.io/optimization-2/) and [Setting up the data and the model](https://cs231n.github.io/neural-networks-2/), on initialization.
- **Free books:** *Deep Learning* (Goodfellow, Bengio and Courville), chapter 6, [Deep Feedforward Networks](https://www.deeplearningbook.org/contents/mlp.html).
- **Papers:** Glorot and Bengio, [Understanding the difficulty of training deep feedforward neural networks](https://proceedings.mlr.press/v9/glorot10a.html) (2010), and He and others, [Delving Deep into Rectifiers](https://arxiv.org/abs/1502.01852) (2015), where the two initializations come from.
- **The data:** scikit-learn's [`load_digits`](https://scikit-learn.org/stable/modules/generated/sklearn.datasets.load_digits.html), from UCI's [Optical Recognition of Handwritten Digits](https://archive.ics.uci.edu/dataset/80/optical+recognition+of+handwritten+digits).

## Lab

The lab is in `labs/ch52-autograd/`:

```bash
cd labs/ch52-autograd
uv sync
uv run pytest
```

`uv sync` installs NumPy, scikit-learn and PyTorch 2.16.0 from PyPI; on a Mac with Apple silicon, that build also runs on its GPU through MPS, which Chapter 53 uses. The tests download nothing: the digits ship inside scikit-learn. The starter has these files:

- `scalar.py`: `Value`'s `__add__`, `__mul__`, `__pow__`, `tanh`, `exp`, `relu` and `backward`, which you write; the rest of its operators, complete
- `tensor.py`: `unbroadcast`, `Tensor`'s `__add__`, `__mul__`, `__matmul__`, `relu`, `sum` and `backward`, and `cross_entropy`, which you write; `tanh`, `mean` and the rest, complete
- `nn.py`: `Linear.__call__`, `MLP.__call__`, `sgd_step` and `train`, which you write; the layers' setup, `zero_grad` and `accuracy`, complete
- `experiments.py`: complete
- three test files: 13 tests in all

All 13 tests fail at the start; after Steps 1 to 4, 4, 8, 9 and 13 pass.

### Step 1: a Value

Write the seven methods in `scalar.py`. Two set the pattern:

```python
    def __mul__(self, other):
        """self * other. Each input gets the output's gradient times the other input's value."""
        raise NotImplementedError("__mul__: not written yet (Step 1)")
```

```python
    def backward(self):
        """Fills in grad for every Value this one depends on.

        Order the graph topologically, inputs before the Values made from them, with each Value
        once even when it's used many times. Set the grad of every Value an operation made (one
        with inputs in _prev) to 0: otherwise a second backward() through the same Values would pass
        the first one's gradients on again. A Value you made yourself keeps its grad, so that
        gradients add up across calls. Set this Value's grad to 1, then call _backward on each
        Value in reverse order, so a Value passes its gradient on only after every Value made from
        it has added to it. Don't recurse: a chain of thousands of operations would pass Python's
        recursion limit. Use your own stack.
        """
        raise NotImplementedError("backward: not written yet (Step 1)")
```

```bash
uv run pytest test_scalar.py
```

The tests check your gradients against values worked out by hand and against PyTorch's, in 64-bit floats.

<details><summary>Hint 1: one operation</summary>

Each operation wraps a plain number in a `Value` (so `2 * x` works), makes the output, then defines a small function that knows how to send the output's gradient back, and stores it on the output:

```python
other = other if isinstance(other, Value) else Value(other)
out = Value(self.data * other.data, (self, other), "*")

def _backward():
    self.grad += other.data * out.grad
    other.grad += self.data * out.grad

out._backward = _backward
return out
```

The function reads `out.grad` when it runs, during the backward pass, not when it's defined.

</details>

<details><summary>Hint 2: a topological order without recursion</summary>

Keep a stack of pairs, (value, done). Pop one: if done, append the value to the order; if it's been seen, skip it; otherwise mark it seen, push (value, True), then push each input not yet seen as (input, False). Every input is appended before the value that used it. `id(v)`, the number Python gives each living object, is a safe key for the seen set.

</details>

### Step 2: a Tensor

Write `unbroadcast` and `Tensor`'s six methods in `tensor.py`:

```python
def unbroadcast(grad, shape):
    """Sums grad down to shape, undoing NumPy's broadcasting.

    Adding a bias of shape (k,) to a batch of shape (n, k) uses the bias once per row, so its
    gradient is the sum over the rows. In general: sum over the leading axes grad has and shape
    doesn't, then, keeping dimensions, over every axis where shape has length 1 and grad doesn't.
    Returns an array of exactly shape.
    """
    raise NotImplementedError("unbroadcast: not written yet (Step 2)")
```

```python
    def __matmul__(self, other):
        """self @ other, for two 2-D arrays: (n, d) @ (d, k) gives (n, k). For out = A @ B, the
        gradients are dA = dout @ B.T and dB = A.T @ dout: each has its input's shape. Raise
        ValueError for any other number of axes: NumPy multiplies those too, but these gradients
        would be wrong for them, sometimes without an error."""
        raise NotImplementedError("__matmul__: not written yet (Step 2)")
```

```bash
uv run pytest test_tensor.py -k "not cross_entropy"
```

One test builds `((A @ W + b).relu() * c - c * 0.5).sum()` with a bias of shape (3,) and a column of shape (5, 1), and compares all four gradients with PyTorch's.

<details><summary>Hint: undoing broadcasting</summary>

Broadcasting can add axes at the front and stretch axes of length 1. Undo the first with `while grad.ndim > len(shape): grad = grad.sum(axis=0)`, then the second by summing, with `keepdims=True`, every axis where `shape` has a 1 and `grad` doesn't. End with `grad.reshape(shape)`, which also turns a sum of everything into shape ().

</details>

### Step 3: the loss

Write `cross_entropy`:

```python
def cross_entropy(logits, labels):
    """Chapter 49's cross-entropy as one Tensor operation: logits (n, k), labels n class numbers.

    Forward: the mean of -log_softmax(logits)[row, label], computed with the max subtracted so it
    never overflows, and never as the log of a softmax, which rounds to 0 for a logit far below the
    largest. Backward: the logits get (softmax(logits) - one_hot(labels)) / n, times the output's
    gradient. Doing it as one operation is faster and more stable than building it from exp, sum
    and log.
    """
    raise NotImplementedError("cross_entropy: not written yet (Step 3)")
```

```bash
uv run pytest test_tensor.py
```

The test adds 1,000 to one row's logits, so a softmax without the max subtracted overflows. In another row, the right class's logit is 2,000 below the largest. There a softmax rounds to 0, and its log is minus infinity, where the true loss is 2,000.

### Step 4: a network that learns

Write `Linear.__call__`, `MLP.__call__`, `sgd_step` and `train` in `nn.py`:

```python
def train(model, X, y, epochs=20, lr=0.1, batch_size=32, seed=0):
    """Trains with mini-batch gradient descent, as in Chapter 49.

    Make one rng = np.random.default_rng(seed). Each epoch, take order = rng.permutation(len(X)) and
    cut it into consecutive batches of batch_size (the last may be shorter). For each batch: zero
    the gradients, compute loss = cross_entropy(model(X[rows]), y[rows]), call loss.backward(), and
    take sgd_step. Returns a list with each epoch's mean batch loss.
    """
    raise NotImplementedError("train: not written yet (Step 4)")
```

```bash
uv run pytest
```

All 13 tests pass. One copies your network's weights into PyTorch and compares the gradients of every layer; another trains both for two epochs on the same batches and compares the weights; the last trains on the digits and needs 93% test accuracy.

### Step 5: the experiments

```bash
uv run python experiments.py all
```

They take about 6 seconds in the sandbox and print this chapter's tables. Expect the same losses and accuracies, which are seeded, or a difference in the last digit, since another machine's math library can add numbers in another order; your times will differ, and on Apple silicon PyTorch may be faster than in the sandbox.

## Break it

1. **Overwrite instead of add.** In `Value.__mul__`, write `self.grad = other.data * out.grad` (and the same for `other`). Two tests fail: `d(a * a)/da = 2a = 6, got 3.0: add to grad with +=, don't overwrite it`, and `y = -20.0, dy/dx = 32.0; PyTorch says -20.0, 46.0`.
2. **Recurse.** In `Value.backward`, build the topological order with a recursive function that visits each input, then appends the value. Keep the rest: the gradients set back to 0, the 1, and the walk in reverse. Every scalar test passes but one: `RecursionError: maximum recursion depth exceeded`, on a chain of 5,000 additions. Python stops at 1,000 nested calls, and graphs built in loops, such as a long sum, or a network that runs the same layer once for each word of a text, pass that easily.
3. **Forget broadcasting.** In `Tensor.__add__`, add `out.grad` to each input's gradient directly, without `unbroadcast`. Four tests fail inside NumPy, every one whose graph adds a bias or a column of numbers. `test_tensor.py`'s says `ValueError: non-broadcastable output operand with shape (5,1) doesn't match the broadcast shape (5,3)`; the three in `test_nn.py` show the network's shapes, such as (3,) against (16,3). A bias's gradient must be summed over the batch.
4. **Start from zeros.** Run `uv run python experiments.py init`. The network that starts with every weight at 0 ends at loss 2.303 and 9.3% test accuracy: the loss of guessing, and a guess's accuracy. No error is raised: a symmetric start fails silently.

## Check

**1. Why does a network need an activation between its layers?**

<details><summary>Answer</summary>

Without one, a stack of linear layers is a single linear layer, since `(X @ W1) @ W2 = X @ (W1 @ W2)`: it can only draw straight boundaries, however deep. A bend such as ReLU lets each layer fold the space, so the stack can fit curves, corners and combinations of features.

</details>

**2. In backward, why must a value wait until every value computed from it has run its `_backward`?**

<details><summary>Answer</summary>

A value's gradient is the sum of the contributions from everything that used it. If it passed its gradient on early, its inputs would get only part of it, and the later contributions would never reach them. Reverse topological order guarantees every user of a value is processed before the value itself.

</details>

**3. What's the gradient of `A @ B` with respect to `A`, and how can you remember where the transpose goes?**

<details><summary>Answer</summary>

`dA = dout @ B.T`, and `dB = A.T @ dout`. Each gradient has its input's shape: `A` is (n, d), `dout` is (n, k) and `B` is (d, k), so the only product that gives (n, d) from `dout` and `B` is `dout @ B.T`. Shapes are the check that catches most mistakes.

</details>

**4. A network starting with all weights at zero stays at 9.3% accuracy. Why doesn't training fix it?**

<details><summary>Answer</summary>

Every hidden neuron starts identical, so they all compute the same output and receive the same gradient, and they stay identical however long you train: the network has one neuron per layer in effect. With ReLU and zero weights, the hidden outputs are 0, so the gradients reaching the weights are 0 as well, and only the last bias moves, toward predicting the commonest digit. Random starts break the symmetry; He's scale keeps the signal from shrinking.

</details>

**5. On this network, the lab's engine trained about three times faster than PyTorch. Should you write your own engine for production?**

<details><summary>Answer</summary>

No. The gap is fixed overhead per operation, and threads that don't pay for themselves, which dominate when the matrices are tiny; on real models PyTorch's kernels, GPU support, optimizers, mixed precision and tooling win by orders of magnitude, and they're tested by far more people. Writing the engine is for understanding: once you have, `loss.backward()` is no longer magic, and you can debug it when it goes wrong.

</details>

## Hard problems

**1. Adam.** Add Adam to `nn.py`: running averages of each weight's gradient g, `m = 0.9 * m + 0.1 * g`, and of its square, `v = 0.999 * v + 0.001 * g**2`. Both start at 0, so their first values are too small. Correct them at step t, counting from 1: divide `m` by `1 - 0.9**t`, and `v` by `1 - 0.999**t`. Then subtract `lr * m / (sqrt(v) + 1e-8)` from the weight, using the corrected values. (It's Algorithm 1 of the [Adam paper](https://arxiv.org/abs/1412.6980).) Train each from the same starting weights with one rng (seed 0) across 15 epochs, and measure test accuracy after each epoch. Done when your table shows, for SGD (the lab's `sgd_step`; libraries use Chapter 49's name for mini-batches too) and for Adam at two learning rates, the first epoch reaching 95% test accuracy and the final accuracy.

<details><summary>Answer</summary>

Adam scales each weight's step by its own gradient history, so weights with small, steady gradients still move. In the sandbox, on the 64-64-10 network, SGD at 0.1 first reached 95% at epoch 5 and ended at 97.7%; Adam at 0.001 took until epoch 8 and ended at 97.2%; Adam at 0.01 reached it at epoch 2 and ended at 98.0%. SGD's epoch 4 got 377 of 397 right, 94.96%, which prints as 0.950 at three decimals: compare counts, not rounded shares. (The train experiment draws its batches differently, seeding each epoch by its number, so its epoch 5 isn't this run's.) Adam's default rate, 0.001, is often too cautious for a small network; a short sweep of learning rates matters with any optimizer.

</details>

**2. Kaggle: Digit Recognizer.** Kaggle's [Digit Recognizer](https://www.kaggle.com/competitions/digit-recognizer) is MNIST: 28-by-28 digits, 784 pixels each. It needs a free Kaggle account, and the competition's rules accepted, to download its data. Train a 784-128-10 network with your engine, then the same in PyTorch, and submit. Done when your write-up compares your validation accuracy, your leaderboard score and both engines' training times; a CPU is enough for a network this size. Give `train` the labels as a flat array of whole numbers, of shape (n,): a column of shape (n, 1) broadcasts inside your `cross_entropy`, and the loss explodes without an error.

**3. Softmax from pieces.** Add `exp`, `log`, `max` along an axis and `sum` along an axis to `Tensor`, build cross-entropy from them, and check it against your fused version. Done when both give the same loss and gradients on moderate logits, and your write-up explains what happens to each at logits of 1,000.

<details><summary>Answer</summary>

Built from pieces, the backward pass runs through `exp`, `sum` and `log` separately, and is slower and uses more memory for the intermediate arrays. Subtracting the row's maximum keeps the forward pass finite; treat the maximum as a constant, with no gradient, since shifting every logit equally changes nothing. Without the shift, `exp(1000)` is infinite: the loss is `inf`, and the softmax, infinity over infinity, is `nan`. So is the gradient of every logit that overflowed, and so, through the products, is nearly every weight's gradient below, since each adds over the rows. The fused version computes `(softmax - one_hot) / n` directly, which is why frameworks provide it.

</details>

**4. Backpropagation by hand.** Write the 64-64-10 network's backward pass yourself in NumPy, without any engine: from the loss, through the last layer, the ReLU and the first layer, to all four gradients. Done when a test shows yours equal to your `Tensor` engine's to 12 decimal places on a batch.

<details><summary>Answer</summary>

With `pre = X @ W1 + b1`, `h = relu(pre)` and `logits = h @ W2 + b2`, it's seven lines:

```python
dlogits = (softmax(logits) - one_hot(y)) / n
dW2 = h.T @ dlogits
db2 = dlogits.sum(axis=0)
dh = dlogits @ W2.T
dpre = dh * (pre > 0)
dW1 = X.T @ dpre
db1 = dpre.sum(axis=0)
```

Every framework does this, generated from each operation's local rule, which is why engineers who've done it once read framework errors about shapes far faster.

</details>

**5. Your network in the browser.** Train a 64-32-10 network with your engine, `MLP([64, 32, 10])`, export its weights as JSON, and write its forward pass in JavaScript: two matrix products, a ReLU and an *argmax*, the position of the largest score. Add an 8-by-8 canvas to draw on, with each pixel from 0 to 16, then divided by 16 as in training. Done when the browser picks the same digit as Python on every test image, and your write-up says how big the model file is.

<details><summary>Answer</summary>

The forward pass is about 20 lines of JavaScript, and a 64-32-10 network has 64 × 32 + 32 + 32 × 10 + 10 = 2,410 weights, about 50 KB as JSON: smaller than many images. JavaScript's numbers are float64, like NumPy's, so the scores agree to the last few bits (the two add in different orders) and the chosen digits match. Forget the division by 16, and a few change, 5 of 397 in the sandbox. With inputs 16 times too big, the scores come out about 16 times too big too, in nearly the same order, because only the biases stay as they were. That's Chapter 49's training-serving skew in one line, and small enough to miss unless you compare every image. Drawn digits look different from the dataset's scanned ones (thickness, centering), so expect worse accuracy on your drawings: a small taste of the training-serving skew Chapter 55 monitors.

</details>

## Write-up

In `notes/ch52.md`, write three things. First, how backward works, in your own words: the graph, local derivatives, reverse topological order and `+=`. Second, your experiment tables, with one sentence under each on what surprised you. Third, one place in a codebase you know where something is computed from a graph of dependencies, and how it decides the order.

## At work

Find a neural network in your product or in a tool your team uses: a ranking model, an embedding model, an on-device model.

1. Find its size (layers or parameters) and where it runs: a server, a GPU, the phone or the browser.
2. Find what number format it's served in (float32, float16, or int8, Chapter 40's quantization to 8 bits), and whether that was measured against the training format.
3. Find how a new version ships: who checks it, against which data.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a model shipped without any comparison against the one it replaced, raise it through your team's usual channel, never in this repo.
