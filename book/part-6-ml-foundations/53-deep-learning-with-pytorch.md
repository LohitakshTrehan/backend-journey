# 53 · Deep learning with PyTorch

A convolutional network finds the same small pattern anywhere in an image with one shared set of weights, and that one idea beats a dense network on images with a sixth of the weights. You'll build a convolution from scratch in NumPy, forward and backward, then train a small CNN (convolutional neural network) in PyTorch on CIFAR-10, a set of 60,000 tiny labeled photos, with augmentation, a warmup-cosine schedule and checkpoints that resume exactly.

## You already know the other end

| On the frontend | In a CNN |
| --- | --- |
| A CSS `blur()`: the same small weighted average at every pixel | A convolution: one small kernel of weights, slid over every position |
| A canvas's `ImageData`: width × height × 4 bytes in a `Uint8ClampedArray` | CIFAR-10's images: uint8 arrays, whole numbers from 0 to 255, of shape (N, 3, 32, 32): N images, 3 colors, 32 rows, 32 columns |
| `srcset` serving a smaller copy of an image | Pooling: a smaller map of the same picture, keeping the strongest responses |
| Testing a layout at many widths, so it doesn't depend on one | Augmentation: each image cropped and mirrored at random, so the model can't memorize one exact view |
| A service worker that picks up where the page left off | A checkpoint: weights, optimizer and schedule saved, so a crash resumes mid-run |
| CSS animations moved to the GPU's compositor | `.to("mps")`: the same tensor code, run on the Mac's GPU |

## Why not Chapter 52's network?

Chapter 52's network read an 8-by-8 digit as 64 numbers in a row. CIFAR-10 is a standard test for image models: 50,000 photos to train on and 10,000 to test, in 10 classes such as cat, ship and truck. Each is 32 by 32 pixels in three colors: 3,072 numbers. Chapter 52's layers are *dense*: every neuron, or *unit*, reads every input. A dense first layer of 512 units has 3,072 × 512 = 1.6 million weights, and it learns pixel (5, 5) and pixel (5, 6) as unrelated inputs. A cat moved three pixels to the left is, to that layer, a different input altogether.

A *convolution* builds in two facts about images. Nearby pixels belong together, so each output looks only at a small patch, such as 3 by 3 (*locality*). And a pattern means the same thing wherever it appears, so the same weights are used at every position (*weight sharing*). Shift the input, and the output shifts with it. A *channel* is one grid of numbers: a color image has three, for red, green and blue. A convolution from C channels to F channels with a k-by-k kernel has F × C × k × k weights plus F biases, whatever the image's size. The lab's first convolution goes from 3 channels to 32 with a 3-by-3 kernel: 32 × 3 × 3 × 3 = 864 weights, where the dense layer had 1.6 million.

The mlp experiment trained a dense network (3,072 inputs to 512, 256 and 10 units) on CIFAR-10 with the same data, augmentation and schedule as the lab's CNN (later sections explain the last two). It ran at two *peak rates*, the highest learning rate the schedule reaches, since a rate that suits one network can be wrong for another:

| Network | Weights | Peak rate | Train accuracy | Validation accuracy | Test accuracy |
| --- | --- | --- | --- | --- | --- |
| Dense | 1,707,274 | 0.1 | 0.482 | 0.460 | 0.466 |
| Dense | 1,707,274 | 0.02 | 0.535 | 0.522 | 0.527 |
| The lab's CNN | 288,746 | 0.1 | 0.906 | 0.880 | 0.874 |

With six times the weights, the dense network got about half the test images right at its better rate; the CNN got 87%.

Chapter 52 built the pieces PyTorch packages. The lab's model is written with them:

| Chapter 52's engine | PyTorch |
| --- | --- |
| `Tensor`, whose `backward()` fills each input's `.grad` | `torch.Tensor`; a weight made with `requires_grad=True` gets `.grad` from `loss.backward()` |
| `Linear` and `MLP` | A class that subclasses `nn.Module`: `__init__` calls `super().__init__()` first, then assigns its layers to `self`; `forward(x)` computes the output, and `model(x)` calls it |
| The list of weights `sgd_step` walks | `model.parameters()`, which finds every layer assigned to `self` |
| `zero_grad`, `backward()`, then `sgd_step` | `optimizer.zero_grad()`, `loss.backward()`, then `optimizer.step()` |
| `cross_entropy` | `F.cross_entropy(logits, labels)`: the same fused, stable operation. In code, `F` is the usual short name for `torch.nn.functional`; in this chapter's shapes, F counts filters |

A layer assigned before `super().__init__()` raises an error. One kept in a plain Python list isn't found by `parameters()`, so it never trains. Use `nn.Sequential`, which runs the layers it's given in order, or `nn.ModuleList`, a list whose layers `parameters()` does find.

## A convolution, step by step

A *kernel* is a small block of weights, one grid for each input channel: a 3-by-3 kernel over a color image has 3 × 3 × 3 = 27 weights. Place it over a patch, multiply each weight by the pixel under it, add them up with a bias, and that's one output number. Slide it one pixel and repeat. A layer has F kernels, called *filters*, and each makes one output *channel*: a map of where its pattern appears. The first layer's filters learn edges and color blobs; later layers combine those into textures, then parts of objects.

Two settings shape the output. *Padding* adds zeros around the input, so a kernel can sit over the edge pixels. *Stride* is the step between positions. Along each axis, the output size is:

```python
out = (n + 2 * padding - k) // stride + 1
```

Here `n` is the input's length along the axis and `k` the kernel's. In Python, `//` isn't a comment: it divides and rounds down, as `Math.floor(a / b)` does. A 32-by-32 image with a 3-by-3 kernel, padding 1 and stride 1 stays 32 by 32: (32 + 2 - 3) // 1 + 1 = 32. With stride 2 it becomes 16 by 16: 31 // 2 is 15, plus 1.

A mathematician's convolution flips the kernel, left to right and top to bottom, before sliding it. PyTorch's `conv2d`, like most libraries', doesn't, so it computes what mathematicians call *cross-correlation*. A learned kernel doesn't care either way: training would find the flipped weights instead.

In the picture, one 3-by-3 kernel slides over a 6-by-6 input, with no bias. Press **Next** to move along a row. Then press **Padding 1** and go to the right edge of the output: the made-up zeros look like an edge there. **Stride 2** moves the kernel two pixels at a time, so the output is smaller. It can also miss things: with **Padding 1**, the false edge is gone, because the kernel never reaches the zeros on the right.

![One small kernel, slid over the picture, finds the edge](../images/ch53-sliding-kernel.png)

*[Click here to play with this interaction](../assets/ch53-sliding-kernel/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#54b242ee-7a55).*

| Choice | Example | Pros | Cons |
| --- | --- | --- | --- |
| Padding to keep the size ("same") | 3 by 3, padding 1 | Layers stack without the map shrinking; edge pixels count | The zeros are made up; edges see less real context |
| No padding ("valid") | 3 by 3, padding 0 | Only real pixels | Each layer trims a pixel from every side |
| Stride 2 | 3 by 3, stride 2 | Halves the map in the same layer, cheaper than a full convolution then a pool | Can skip fine detail |
| A 1-by-1 kernel | 64 channels to 32 | Mixes channels at each pixel cheaply | Sees no neighbors |
| Depthwise separable | One 3 by 3 per channel, then a 1 by 1 to mix the channels. From 64 channels to 64, that's 576 + 4,096 = 4,672 weights, where a full 3 by 3 has 36,864 | About 8 to 9 times fewer weights and steps at 3 by 3; the kind used by models made for phones, such as [MobileNets](https://arxiv.org/abs/1704.04861) | A little less accurate for the same width |

## Convolution as one matrix product

A loop that computes one output number at a time is easy to read and very slow. The trick most libraries use, in some form, is *im2col*: copy every patch the kernel covers into one row of a matrix. (The name means "image to columns": many versions make each patch a column. The lab's makes it a row, so the product reads like Chapter 52's `X @ W`.) Take N images of C channels, a k-by-k kernel, and an output OH numbers high and OW wide. There's a row per output position, N × OH × OW rows, and C × k × k columns. For one image, the lab's first layer makes 32 × 32 = 1,024 rows of 3 × 3 × 3 = 27 numbers. Reshape the F filters into a (F, C × k × k) matrix (`w.reshape(F, -1)`, where -1 tells NumPy to work out that length itself), and the whole layer becomes one matrix product, plus the bias:

![A convolution is one matrix product: each patch becomes a row](../images/ch53-im2col.png)

```python
cols = im2col(x, kh, kw, stride, padding)     # (N * OH * OW, C * kh * kw)
out = cols @ w.reshape(F, -1).T + b           # (N * OH * OW, F), then reshaped to (N, F, OH, OW)
```

The backward pass is Chapter 52's rules for a matrix product. The bias's gradient sums the output's gradient over every position; the weights' gradient is `dout.T @ cols`; and the patches' gradient is `dout @ W`, with `W` the filters as an (F, C × k × k) matrix and `dout` the output's gradient as (N × OH × OW, F). Those patch gradients then go back where their pixels came from, through *col2im*. Where patches overlap, a pixel was used by several of them, so it gets the sum of their gradients: add, never assign, as with Chapter 52's `+=`.

The conv experiment ran one layer three ways, on 16 images of 3 by 32 by 32 with 32 filters of 3 by 3 and padding 1, on the sandbox's 4 CPU threads; each time is the median of four runs:

| Method | Forward, ms | Backward, ms | Numbers |
| --- | --- | --- | --- |
| Loops, one number at a time | 1,685 |  | float64 |
| im2col and one matrix product | 4.7 | 4.05 | float64 |
| PyTorch's conv2d | 0.23 | 1.35 | float64 |
| PyTorch's conv2d | 0.14 | 0.80 | float32 |

The loops are about 350 times slower than im2col, which turns the work into one call to an optimized matrix library. PyTorch is faster again. In float64 on the sandbox's CPU it ran the same im2col and matrix product (`_slow_conv2d_forward`, by PyTorch's profiler), as compiled code; in float32 it called oneDNN, a library that picks among several algorithms per layer, as cuDNN does on an Nvidia GPU. Im2col's price is memory: each pixel is copied into up to k × k rows, nine times for a 3-by-3 kernel.

## Pooling, and the shape of the network

A *max pool* of 2 by 2 keeps the largest of each 2-by-2 block, which halves the map's width and height. It keeps "the pattern is here somewhere" and drops exactly where. Each halving also doubles the distance, in the original image, between the inputs of the next 3-by-3 kernel. By the last convolution, each unit depends on a 32-by-32 region: as wide as the whole image. The region a unit depends on is its *receptive field*.

Here is that growth in the lab's network, through its six convolutions and the two pools between them. After each pool, a kernel's inputs lie twice as far apart, so it adds twice as many pixels to the view. Without the pools, six 3-by-3 kernels would reach only 13 pixels. The last bar is as wide as the image but not centered on it: the layer has 8 units across, so none sits exactly in the middle. This one hangs two pixels off the left edge, and misses the last two on the right.

![Two pools stretch six small kernels to a 32-pixel view](../images/ch53-layer-views.png)

The lab's `SmallCNN` has three stages, each of two 3-by-3 convolutions and a pool, doubling the channels as the map halves. (The next section explains batch norm and dropout.)

| Layer | Output shape | Weights |
| --- | --- | --- |
| Input | 3 × 32 × 32 |  |
| Stage 1: two convolutions, batch norm, ReLU, pool | 32 × 16 × 16 | 10,208 |
| Stage 2 | 64 × 8 × 8 | 55,552 |
| Stage 3 | 128 × 4 × 4 | 221,696 |
| Average over positions, dropout, linear | 10 | 1,290 |
| Total |  | 288,746 |

Take Stage 1's count. Its first convolution has 3 × 32 × 9 = 864 weights and its second 32 × 32 × 9 = 9,216. Each batch norm adds 64, two for each of 32 channels, which makes 10,208. Most weights sit in the last stage, where the channels are many. The end averages each channel over its 4 × 4 positions, *global average pooling*, instead of flattening 2,048 numbers into the linear layer: that saves 19,200 weights, and the network accepts images of any size of 8 or more. An average works on a map of any size, and 8 pixels, halved three times, still leave one position.

## Batch norm and dropout: two modes

*Batch normalization* rescales each channel over the batch, to mean 0 and standard deviation 1, then applies a learned scale and shift. Those are two weights per channel, written γ and β, with which the network can undo the rescaling where another range works better. Batch norm allows larger learning rates and makes the starting weights matter less (Chapter 52's depth table showed what happens without that help). Why it helps is still debated: the original paper said it steadies each layer's inputs while the layers before it change, and later work ([Santurkar and others, 2018](https://arxiv.org/abs/1805.11604)) found it mostly smooths the *loss surface*, the loss pictured as a landscape over the weights. On smoother ground, the gradient stays a good guide for longer, so larger steps are safe. Batch norm also keeps running averages of the mean and variance it saw, and each batch moves them a tenth of the way to its own. (This *variance* is the standard deviation squared, not Chapter 50's word for overfitting.)

*Dropout* sets each unit to 0 with probability p during training, and scales the rest by 1 / (1 - p). With p = 0.2, four fifths of the units stay, each times 1.25, so the next layer's sums keep the same average size with dropout on or off. No unit can rely on one particular other unit being there, which works like training many smaller networks at once. The lab's network drops 20% of the 128 averaged features before the last layer.

Both behave differently in training and in use. `model.train()` makes batch norm use the batch's own statistics and update its running averages, and turns dropout on; `model.eval()` makes batch norm use the running averages and turns dropout off. Forget `model.eval()` before scoring, and an image's answer depends on which other images share its batch, and every scored batch quietly rewrites the running averages.

The picture puts one image in two batches of four. In **Training mode**, switch between **Dark neighbors** and **Bright neighbors**: the image stays the same, and its number doesn't. Then press **Evaluation mode**. Each view starts again from the same trained model, with a running mean of 2. (A real channel has many numbers per image, one for each position, and batch norm averages over all of them.)

![In training mode, an image's number depends on its neighbors](../images/ch53-batch-norm.png)

*[Click here to play with this interaction](../assets/ch53-batch-norm/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#54b242ee-7a55).*

The evalmode experiment scored the trained CNN on the test set:

| How the model was run | Batch size | Test accuracy |
| --- | --- | --- |
| Evaluation mode (`model.eval()`) | 512 | 0.874 |
| Training mode, by mistake | 512 | 0.846 |
| Training mode, by mistake | 16 | 0.814 |
| Evaluation mode again, after the batches of 16 | 512 | 0.851 |

The smaller the batch, the noisier its statistics, and the worse the answers. The last row is the quieter harm: those training-mode passes rewrote the running averages, and the model lost 2.3 points for as long as that process kept it.

| Normalization | Normalizes over | Pros | Cons |
| --- | --- | --- | --- |
| Batch norm | Each channel, across the batch and positions | Fast training, the CNN default; free at serving time, since it folds into the convolution (Hard problem 2) | Unreliable with very small batches; two modes to get right |
| Layer norm | Each example, across its features | Independent of the batch; what transformers use (Chapter 54) | In CNNs, often a little worse, unless the design was made for it |
| Group norm | Each example, across groups of channels | Works with batches of 1 or 2, often all that fits in memory for *detection* models, which find and box each object in a large image | Another setting to tune (the number of groups) |
| None |  | One mode; simpler | Deep networks train slower and need smaller rates |

The batchnorm experiment trained the same network without it:

| Network | Validation accuracy, epoch 3 | Last training accuracy | Test accuracy |
| --- | --- | --- | --- |
| With batch norm | 0.734 | 0.906 | 0.874 |
| Without (a bias on each convolution instead) | 0.429 | 0.834 | 0.816 |

At the same peak rate of 0.1, the network without batch norm still trained, but slowly: 43% on validation after 3 epochs against 73%, and 5.8 points lower on the test set after 15.

## Feeding the model: datasets, loaders and augmentation

PyTorch splits data loading in two. A `Dataset` says how many items there are (`__len__`) and returns item i (`__getitem__`). A `DataLoader` wraps it: it shuffles the indices, groups items into batches, stacks them into tensors, and can load in worker processes. The lab's `ImageTensors` serves images already in memory, and its loader shuffles with a seeded generator of its own, so an epoch's order can be repeated exactly.

*Augmentation* makes new training images from old ones at random, keeping their labels: the standard CIFAR-10 recipe pads each image with 4 pixels of zeros, crops a random 32-by-32 window, and mirrors half of them left to right. The padded image is 40 by 40, so the window can start at any of 9 rows and 9 columns: 81 crops. Each can be mirrored or not, which gives an image 162 versions, so the model rarely sees exactly the same picture twice and can't simply memorize the training set. Don't flip vertically: upside-down trucks aren't in the test set. The augment experiment trained the same network without it:

| Training | Last training accuracy | Last validation accuracy | Last validation loss | Test accuracy |
| --- | --- | --- | --- | --- |
| With augmentation | 0.906 | 0.880 | 0.362 | 0.874 |
| Without | 0.990 | 0.862 | 0.450 | 0.860 |

Without augmentation, the network got 99% of its training images right and 86% of new ones: it memorized. With it, training accuracy stayed at 91%, close to the 88% on validation, and the test score rose 1.4 points. The validation loss without augmentation never turned upward in 15 epochs; the memorizing shows in the gap between the two accuracies.

| Where augmentation runs | Example | Pros | Cons |
| --- | --- | --- | --- |
| Per image, in loader workers | torchvision's `v2.RandomCrop(32, padding=4)` in a `Dataset`, with `num_workers=4` | The standard; needed when images are files to decode, such as the JPEGs of ImageNet, a standard set of over a million labeled photos | Process start-up and copying; on macOS, workers need the script's code under `if __name__ == "__main__":` |
| Per batch, on the model's device | The lab's `augment`, after `.to(device)` | One call per batch, on the GPU; no workers | Needs the data in memory, and the same operations for the whole batch |
| Saved copies | Augmented images written to disk once | No work while training | A fixed few variants: the model sees the same copies again |

Other augmentations go further: color changes, cutting out squares ([Cutout](https://arxiv.org/abs/1708.04552)), or blending two images and their labels ([Mixup](https://arxiv.org/abs/1710.09412)). [RandAugment](https://arxiv.org/abs/1909.13719) applies to each image a few operations drawn at random from a list of 14, such as rotating it or changing its contrast. Each fits some data and not others: color changes would hurt a model that must tell ripe fruit from unripe.

The `__main__` line in the table has a reason. On macOS, Python starts each worker as a fresh process, which first runs your script again to find its functions. `__name__` is `"__main__"` only in the process you started, so the code under that line runs once. Without the line, each worker would try to start workers of its own, and Python stops with an error.

## The learning rate over time

Chapter 49 found the edge where a learning rate diverges, and Chapter 52 swept a few fixed rates. In practice the rate changes during training, on a *schedule*. Early, the weights are random, the gradients large and batch norm's statistics unsettled, so a full-size step can throw the network somewhere it never recovers from. Late, large steps bounce around a minimum that smaller steps would settle into. The lab's schedule does both: a *warmup* raises the rate in equal steps from near 0 to its peak over the first epoch, then a *cosine decay* lowers it along half a cosine wave to 0 at the last step. The shape is close to CSS's `ease-in-out`: a quarter of the way through the decay, the rate is still 85% of its peak; halfway through it's 50%, and at three quarters 15%.

```python
lr = peak * (step + 1) / warmup                                        # while step < warmup
lr = final + (peak - final) * (1 + cos(pi * progress)) / 2             # after; progress runs 0 to 1
```

| Schedule | Example | Pros | Cons |
| --- | --- | --- | --- |
| Constant | 0.1 throughout | Nothing to tune; fine for short runs and fine-tuning | Never settles: ends noisy |
| Step decay | 0.1, then ÷10 at 50% and 75% of training | The recipe of [ResNet](https://arxiv.org/abs/1512.03385), the 2015 network whose residual connections (Chapter 52) made over 100 layers trainable; easy to reason about | Two more settings; the drops jolt training |
| Warmup, then cosine | 1 epoch up to 0.1, then down to 0 | Smooth; one setting beyond the peak; the common default for CNNs and transformers (Chapter 54) | You must know the run's length in advance |
| One-cycle | Up to a high peak over about 30% of the run, then far down, with momentum moving the other way | Trains fast in few epochs | More settings; peaks need a range test (Hard problem 4) |

The picture shows four schedules over the lab's 15 epochs: a constant rate, step decay, and the cosine without and with its warmup. In the last, the first epoch is the warmup, and the curve after it is half a cosine wave.

![Every schedule that ended low beat the one that stayed high](../images/ch53-four-schedules.png)

The schedules experiment trained the same network four ways:

| Schedule | Last training accuracy | Best epoch | Its validation accuracy | Its test accuracy |
| --- | --- | --- | --- | --- |
| Constant 0.1 | 0.836 | 13 | 0.825 | 0.822 |
| Step decay (÷10 at 50% and 75%) | 0.881 | 14 | 0.870 | 0.866 |
| Cosine, no warmup | 0.901 | 15 | 0.878 | 0.872 |
| Warmup, then cosine | 0.906 | 15 | 0.880 | 0.874 |

Lowering the rate is what matters most: the constant rate ended 5 points behind, still bouncing (its validation accuracy was 0.825 at epoch 13 and 0.815 at 14). Warmup changed little here, 0.2 points: with batches of 128 and batch norm, the first steps are already stable. It earns its place with large batches, whose rate is usually raised in proportion: twice the batch, twice the rate. It also helps with higher peaks, and with Adam or its variant AdamW, the usual optimizers for transformers. Adam scales each step by running averages, and at the start those rest on a few gradients only, so its first steps can be far off ([Liu and others, 2019](https://arxiv.org/abs/1908.03265)).

The schedule steps once per batch, not once per epoch: the lab's 15 epochs are 5,265 steps, and the warmup is the first 351 of them.

## The optimizer and weight decay

The lab trains with SGD, *momentum* 0.9 with Nesterov's variant, and weight decay 5e-4. (Chapter 49 used the name SGD for steps on one row. PyTorch uses it for the plain step at any batch size: here, 128 images.) With momentum, each step moves along a *velocity*, a sum of recent gradients in which the old ones fade: `v = 0.9 * v + gradient`, then `w = w - lr * v`. If the gradient is 1 every time, the velocity goes 1, 1.9, 2.71 and on toward 10. If it flips between 1 and -1, the velocity stays near 0.5 in size. So steps that agree add up, and steps that disagree cancel. *Nesterov* momentum takes the gradient a little ahead, where the velocity is about to carry the weights, which corrects overshoots sooner. *Weight decay* shrinks every weight a little each step, a penalty on large weights like Chapter 50's L2 penalty: 0.0005 of the weight is added to its gradient, so a weight the data no longer pushes on drifts back toward 0. The lab doesn't decay batch norm's scales and shifts or the biases: shrinking them toward 0 fights what batch norm does, and they're too few to overfit. PyTorch calls weights that share settings a *parameter group*, so the lab's optimizer has two.

| Optimizer | Pros | Cons |
| --- | --- | --- |
| SGD with momentum | The CIFAR and ImageNet classic; for CNNs, often *generalizes* slightly better: it does better on images it never saw | Needs a good rate and a schedule |
| Adam (Chapter 52's Hard problem 1) | Scales each weight's step by its own gradient history; works with little tuning | An L2 penalty is added to the gradient, so that history scales it too, and weights with large gradients decay less than the others |
| AdamW | Adam with the decay applied separately, as intended; the transformer default (Chapter 54) | Like Adam, two running averages per weight: its state takes twice the weights' memory |

## On the Mac's GPU

PyTorch runs the same code on any *device*: `"cpu"`; `"cuda"`, an NVIDIA GPU, as on Kaggle; or `"mps"`, the GPU in your M1. The names come from the software in between: [CUDA](https://developer.nvidia.com/cuda) is NVIDIA's platform for running general programs on its GPUs, and Metal Performance Shaders is Apple's library of tuned GPU operations. The model and every batch must be on the same one: `model.to(device)` once, and each batch's `.to(device)` as it arrives. The lab's `pick_device` chooses the fastest available. Three things differ on MPS. It has no float64, so a tensor made from a NumPy float64 array must become float32 first: the lab keeps images as uint8 until `normalize` makes float32. A few operations aren't written for it yet: setting `PYTORCH_ENABLE_MPS_FALLBACK=1` runs those on the CPU instead, slowly. And GPU calls return before the work is done, like an async function that nobody awaits. So timing code must first call `torch.mps.synchronize()`, which waits for the GPU to finish, as the devices experiment does.

The M1 shares one memory between CPU and GPU, so `.to("mps")` copies the tensor into the GPU's buffers without crossing a bus to a graphics card: a cheaper copy, but still a copy, and still needed. *Mixed precision* (`torch.autocast(device_type="mps", dtype=torch.float16)`) runs the operations it lists, convolutions and matrix products among them, in 16-bit floats, faster and in half the memory, while keeping the weights and the rest in float32, as Chapter 52's production notes said. Float16 also needs the loss scaled up, or small gradients round to 0: `torch.amp.GradScaler` does that, on the GPU it runs on.

The devices experiment timed training steps on each device the sandbox has, over four runs:

| Device | ms per training step | Seconds for an epoch's 351 steps |
| --- | --- | --- |
| The sandbox's CPU, 4 threads | 94 to 103 | 33 to 36 |
| Your Mac's CPU |  |  |
| Your Mac's GPU (MPS) |  |  |

A whole epoch took 35 to 60 seconds in the experiments, 39 at the median: the steps' 33 to 36, plus loading, augmenting, and the pass over the validation images.

The sandbox has no GPU; your runs fill in the Mac's rows. If a full run takes too long on the Mac, Kaggle's notebooks offer free NVIDIA GPUs within a usage quota (check the current limits in its notebooks documentation): Hard problem 1 runs the lab there. Choose the T4 accelerator: PyTorch 2.16's Linux *wheels*, the ready-built packages `uv` installs, are built for CUDA 13, which no longer supports older GPUs such as the P100. The notebook needs Internet access, a setting of the notebook, to run `uv sync` and `fetch.py`.

## Checkpoints, resuming and early stopping

A long run will be interrupted: a laptop sleeps, a Kaggle session times out, a cloud machine is taken back. A *checkpoint* saved every epoch makes that cost one epoch, not the run. Resuming exactly needs more than the weights:

| Saved | Why |
| --- | --- |
| The model's `state_dict()`, a dictionary from each tensor's name to its values, including batch norm's running averages | The weights, and the statistics used at evaluation |
| The optimizer's state | Momentum's velocities: without them, the first steps after a resume are different |
| The scheduler's state | Its step count: without it, the warmup starts again |
| The early stopper, the epoch and the history | Where to continue, and when to stop |
| The config, with the normalization statistics | The model can't be used without them (Chapter 49) |

Randomness needs care too. The lab seeds each epoch from the run's seed and the epoch's number: the shuffle, the augmentation and dropout. Epoch 3 then draws the same numbers whether the run started at epoch 1 or resumed at epoch 3, and the lab's test checks that a run killed in epoch 3 and resumed ends with exactly the weights of a run never stopped. That's on a CPU. On a GPU, some operations may add numbers in an order that changes from run to run, so a resumed run can come out slightly different. PyTorch's Reproducibility page, in Go deeper, lists the settings that limit it.

Two more habits come from earlier chapters. Save to a temporary file, sync it to the disk, rename it over the old checkpoint, then sync the folder, as Chapter 37's atomic output files did: the lab's complete `write_atomically` does all four. A rename alone survives a crash of the process, but after a power cut the new name could point at data that never reached the disk. On a Mac, `fsync`, the call behind both syncs, stops at the drive's own cache (Chapter 16), so `write_atomically` asks for `F_FULLFSYNC` too. And load with `torch.load(path, weights_only=True)`: a checkpoint is a Python pickle, and, as Chapter 18 warned, unpickling a file from elsewhere can run any code in it. `weights_only` accepts only tensors and plain data. It has been `torch.load`'s default since PyTorch 2.6, so the setting to avoid is `weights_only=False`.

*Early stopping* watches the validation loss after each epoch, keeps the weights of the best epoch, and stops after `patience` epochs without improvement: the validation curve tells you when more training only memorizes, as Chapter 51's histogram boosting stopped adding trees. The lab's main run used no patience, since its cosine schedule is fixed in length; it still ends holding its best epoch's weights.

## What it learned

The train experiment ran the lab's CNN for 15 epochs on 45,000 images, holding out 5,000 for validation:

| Epoch | Rate at the end | Training loss | Training accuracy | Validation loss | Validation accuracy |
| --- | --- | --- | --- | --- | --- |
| 1 | 0.1000 | 1.447 | 0.468 | 1.143 | 0.590 |
| 2 | 0.0987 | 0.953 | 0.663 | 0.881 | 0.688 |
| 3 | 0.0950 | 0.776 | 0.729 | 0.779 | 0.734 |
| 4 | 0.0891 | 0.683 | 0.765 | 0.904 | 0.716 |
| 5 | 0.0812 | 0.626 | 0.785 | 0.744 | 0.747 |
| 6 | 0.0717 | 0.579 | 0.801 | 0.700 | 0.767 |
| 7 | 0.0611 | 0.543 | 0.814 | 0.597 | 0.802 |
| 8 | 0.0500 | 0.495 | 0.828 | 0.630 | 0.796 |
| 9 | 0.0389 | 0.461 | 0.841 | 0.496 | 0.836 |
| 10 | 0.0283 | 0.419 | 0.856 | 0.470 | 0.843 |
| 11 | 0.0188 | 0.379 | 0.869 | 0.432 | 0.855 |
| 12 | 0.0109 | 0.344 | 0.882 | 0.403 | 0.866 |
| 13 | 0.0050 | 0.310 | 0.895 | 0.391 | 0.874 |
| 14 | 0.0013 | 0.286 | 0.903 | 0.363 | 0.877 |
| 15 | 0.0000 | 0.274 | 0.906 | 0.362 | 0.880 |

Its best validation loss came at the last epoch, as a cosine schedule usually gives, so early stopping had nothing to cut. Those weights scored 0.874 on the 10,000 test images, which no choice above had seen. The training loss fell fastest while the rate was high and kept falling as it went to 0; the validation loss followed, about 0.09 above it at the end. On the way it went up twice, at epochs 4 and 8, while the rate was still at half its peak or more. From epoch 9 on, as the rate kept falling, it improved every time.

The classes experiment broke the test accuracy down by class:

| Class | Test accuracy | Class | Test accuracy |
| --- | --- | --- | --- |
| airplane | 0.870 | dog | 0.829 |
| automobile | 0.942 | frog | 0.911 |
| bird | 0.823 | horse | 0.888 |
| cat | 0.743 | ship | 0.935 |
| deer | 0.875 | truck | 0.926 |

Its most common mistakes were cats taken for dogs (97 of the 1,000 test cats) and dogs taken for cats (92), then cats for birds (48) and airplanes for birds (43): small, furry, four-legged animals at 32 pixels, and things against a sky.

## In production

- **Evaluation mode is part of the model.** A serving path that forgets `model.eval()` gives each user an answer that depends on who else is in the batch. Test it as the lab does: one image alone must score the same as in a batch.
- **Preprocessing travels with the weights.** The channel means and deviations, the uint8-to-float scaling, the color order (RGB, not the BGR some camera libraries return) and the image size are part of the model. A phone app that resizes differently from training is Chapter 49's training-serving skew, and it fails without an error.
- **Smaller for serving.** Batch norm folds into the convolution before it (Hard problem 2), and int8 quantization, which stores each weight in 1 byte instead of float32's 4, cuts the model to a quarter (Chapter 40). Models leave PyTorch through export formats: ONNX for servers, Core ML for iPhones, LiteRT (formerly TensorFlow Lite) for Android. Compare the exported model's answers with the original's on real images before shipping it.
- **Training jobs get interrupted.** *Preemptible* cloud machines are spare capacity that the provider can take back at any moment. They cost far less, and checkpoints are what make them usable. Keep the last few, write them atomically, and load only with `weights_only=True`.
- **Know your epoch.** A GPU hour costs money, so the time per epoch, the epochs to the best validation loss, and early stopping are budget numbers, not trivia.
- **Watch the inputs.** A new camera, a new country or a new kind of photo moves the input's distribution, and the model still answers confidently. Log the inputs' statistics and the outputs' confidence; Chapter 55 builds the drift check.

## What the lab builds

The lab is `labs/ch53-cnn/`, in Python with NumPy, PyTorch and torchvision. You write a convolution in NumPy, forward and backward through im2col; the data pipeline, with a dataset, a seeded loader, normalization and augmentation; the CNN; the optimizer and the warmup-cosine schedule; and the training loop, with evaluation, early stopping and checkpoints that resume exactly. Then ten experiments print this chapter's tables. It's two weeks, 12 to 16 hours: Steps 1 to 3 in the first, and Steps 4 to 7 and a Hard problem in the second.

## Read alongside

**Core, this week:**

- **Stanford's CS231n notes:** [Convolutional Neural Networks](https://cs231n.github.io/convolutional-networks/), which works through the sizes, the weights and im2col with pictures.
- **Dive into Deep Learning:** [Convolutional Neural Networks](https://d2l.ai/chapter_convolutional-neural-networks/index.html) (chapter 6), [Normalization Layers](https://d2l.ai/chapter_convolutional-modern/batch-norm.html), [Schedules](https://d2l.ai/chapter_optimization/lr-scheduler.html) and [Image Augmentation](https://d2l.ai/chapter_computer-vision/image-augmentation.html).
- **PyTorch's tutorials:** [Training a Classifier](https://docs.pytorch.org/tutorials/beginner/blitz/cifar10_tutorial.html), the same dataset in a short, plain version; [Datasets & DataLoaders](https://docs.pytorch.org/tutorials/beginner/basics/data_tutorial.html); and [Saving and Loading Models](https://docs.pytorch.org/tutorials/beginner/saving_loading_models.html).
- **3Blue1Brown:** [But what is a convolution?](https://www.youtube.com/watch?v=KuXjwB4LzSA)
- **AlgoMaster:** ML System Design's [Data Sampling and Augmentation](https://algomaster.io/learn/ml-system-design/data-sampling-and-augmentation) and [Hyperparameter Tuning](https://algomaster.io/learn/ml-system-design/hyperparameter-tuning), and the [Optimizers](https://algomaster.io/animations/ai-ml/ml-optimizers) and [Regularization](https://algomaster.io/animations/ai-ml/ml-regularization) animations.

**Go deeper:**

- **Andrej Karpathy:** [A Recipe for Training Neural Networks](https://karpathy.github.io/2019/04/25/recipe/), a practitioner's checklist: overfit one batch first, then add *regularization*, the name for anything that holds memorizing back, such as dropout, weight decay and augmentation.
- **PyTorch's documentation:** [MPS backend](https://docs.pytorch.org/docs/stable/notes/mps.html), [Reproducibility](https://docs.pytorch.org/docs/stable/notes/randomness.html), [torch.load](https://docs.pytorch.org/docs/stable/generated/torch.load.html) (on `weights_only`), [torch.optim](https://docs.pytorch.org/docs/stable/optim.html) (on schedulers), [Automatic Mixed Precision](https://docs.pytorch.org/docs/stable/amp.html) and the [Performance Tuning Guide](https://docs.pytorch.org/tutorials/recipes/recipes/tuning_guide.html); torchvision's [Transforming images](https://docs.pytorch.org/vision/stable/transforms.html) and [CIFAR10](https://docs.pytorch.org/vision/stable/generated/torchvision.datasets.CIFAR10.html).
- **AlgoMaster:** ML System Design's [Transfer Learning vs Fine-Tuning](https://algomaster.io/learn/ml-system-design/transfer-learning-and-fine-tuning), [Model Quantization and Optimization](https://algomaster.io/learn/ml-system-design/model-optimization), [Distributed Training](https://algomaster.io/learn/ml-system-design/distributed-training), [ML Loss Functions: Cross-Entropy vs MSE](https://algomaster.io/learn/ml-system-design/loss-functions-and-optimization) and the [Image Search ML System Design](https://algomaster.io/learn/ml-system-design/design-image-search-system) (Hard problem 5); and the [Vision Transformer](https://algomaster.io/animations/ai-ml/ai-vision-transformer) animation, the attention-based alternative to convolutions that Chapter 54's transformer leads to.
- **Free books:** *Deep Learning* (Goodfellow, Bengio and Courville), chapter 9, [Convolutional Networks](https://www.deeplearningbook.org/contents/convnets.html).
- **Papers:** Ioffe and Szegedy, [Batch Normalization](https://arxiv.org/abs/1502.03167) (2015), and Srivastava and others, [Dropout](https://jmlr.org/papers/v15/srivastava14a.html) (2014). On schedules and optimizers: Goyal and others, [Accurate, Large Minibatch SGD](https://arxiv.org/abs/1706.02677) (2017), on warmup; Loshchilov and Hutter, [SGDR](https://arxiv.org/abs/1608.03983) (2016), on the cosine schedule, and [Decoupled Weight Decay Regularization](https://arxiv.org/abs/1711.05101) (2017), AdamW; Smith and Topin, [Super-Convergence](https://arxiv.org/abs/1708.07120) (2017), one-cycle. And He and others, [Deep Residual Learning](https://arxiv.org/abs/1512.03385) (2015), ResNet.
- **Kaggle:** the [CIFAR-10 - Object Recognition in Images](https://www.kaggle.com/competitions/cifar-10) competition (Hard problem 1), and its [Notebooks documentation](https://www.kaggle.com/docs/notebooks), on GPUs and their quotas.
- **The data:** the [CIFAR-10 and CIFAR-100 datasets](https://www.cs.toronto.edu/~kriz/cifar.html) page, from Alex Krizhevsky's 2009 report.

## Lab

The lab is in `labs/ch53-cnn/`:

```bash
cd labs/ch53-cnn
uv sync
uv run pytest
```

`uv sync` installs NumPy, PyTorch 2.16.0 and torchvision 0.29.2. The tests download nothing: they train on small made-up images, 16 by 16 pixels in four classes (stripes each way, a square, a checkerboard), with a tenth of the labels changed at random so no model scores 100%. The starter has these files:

- `conv.py`: `out_size`, `im2col`, `conv2d`, `col2im` and `conv2d_backward`, which you write; `conv2d_loops`, complete
- `data.py`: `ImageTensors`' `__len__` and `__getitem__`, `make_loader`, `channel_stats`, `normalize`, `random_crop` and `random_flip`, which you write; loading CIFAR-10, the validation split, the made-up images and `augment`, complete
- `model.py`: `SmallCNN`, which you write; `conv_block` and `count_parameters`, complete
- `schedule.py`: `make_optimizer`, `warmup_cosine` and `make_scheduler`, which you write
- `train.py`: `train_epoch`, `evaluate`, `EarlyStopping`'s methods, `save_checkpoint`, `load_checkpoint` and `fit`, which you write; `Config`, `pick_device`, `epoch_seed`, `to_disk` and `write_atomically`, complete
- `fetch.py` and `experiments.py`: complete
- five test files: 21 tests in all

All 21 tests fail at the start. Steps 1 to 6 pass 3, 5, 9, 11, 14 and 21 of them.

### Step 1: a convolution

Write `out_size`, `im2col` and `conv2d` in `conv.py`:

```python
def im2col(x, kh, kw, stride=1, padding=0):
    """Unfolds every patch the kernel covers into one row, so a convolution becomes one matrix product.

    x is (N, C, H, W); pad H and W with zeros on both sides first. Returns cols of shape
    (N * OH * OW, C * kh * kw), in x's dtype. Row n * OH * OW + oh * OW + ow holds the patch under
    output position (oh, ow) of image n; column c * kh * kw + i * kw + j holds padded x[n, c,
    oh * stride + i, ow * stride + j]. That column order matches w.reshape(F, C * kh * kw).
    """
    raise NotImplementedError("im2col: not written yet (Step 1)")
```

```bash
uv run pytest test_conv.py -k "not col2im and not backward"
```

The tests compare your patches with a loop over the padded image, and your `conv2d` with PyTorch's on five shapes: strides of 1 to 3, padding of 0 to 2, and kernels that aren't square.

<details><summary>Hint 1: one loop per kernel position, not per output</summary>

For each kernel offset (i, j), the pixels under that offset at every output position form one strided slice of the padded image: `xp[:, :, i:i + stride * oh:stride, j:j + stride * ow:stride]`, of shape (N, C, OH, OW). Fill a (N, C, kh, kw, OH, OW) array with those kh × kw slices, then move the axes to (N, OH, OW, C, kh, kw) with `transpose` and reshape to (N \* OH \* OW, C \* kh \* kw). A slice's third number is its step: `a[0:6:2]` takes items 0, 2 and 4.

</details>

<details><summary>Hint 2: back to an image's shape</summary>

`cols @ w.reshape(F, -1).T + b` is (N \* OH \* OW, F): one row per output position, one column per filter. Reshape it to (N, OH, OW, F), then `transpose(0, 3, 1, 2)` to (N, F, OH, OW).

</details>

### Step 2: the backward pass

Write `col2im` and `conv2d_backward`:

```python
def col2im(cols, x_shape, kh, kw, stride=1, padding=0):
    """The reverse of im2col, for gradients: adds each row's values back where its patch came from.

    cols is (N * OH * OW, C * kh * kw) in im2col's layout. Patches overlap when stride < kernel, so
    a pixel inside several patches gets the sum of all their values: add, never assign. Work on a
    padded array of zeros, then cut the padding off. Returns an array of x_shape, in cols's dtype.
    """
    raise NotImplementedError("col2im: not written yet (Step 2)")
```

```bash
uv run pytest test_conv.py
```

One test feeds `col2im` a matrix of ones, so each pixel should hold the number of patches that covered it; another compares all three gradients with PyTorch's autograd on the five shapes.

<details><summary>Hint: col2im is im2col's loop, reversed</summary>

Reshape the rows back to (N, OH, OW, C, kh, kw) and transpose to (N, C, kh, kw, OH, OW). Then, for each offset (i, j), add `cols[:, :, i, j]` into the same strided slice of a zero array of the padded shape that im2col read from. Cut the padding off at the end: `xp[:, :, padding:padding + H, padding:padding + W]`.

</details>

### Step 3: feeding the model

Write the seven functions in `data.py`. The one that takes the most thought:

```python
def random_crop(images, padding, generator):
    """Pads each side of every image with `padding` zeros, then cuts a window of the original size
    at a random offset, chosen separately for each image: rows and columns from 0 to 2 * padding.

    images is (N, C, H, W) on any device. Draw the N offsets from generator, a CPU torch.Generator,
    never from torch's global random state; then move them to images.device. Returns a new tensor
    of the same shape and dtype.
    """
    raise NotImplementedError("random_crop: not written yet (Step 3)")
```

```bash
uv run pytest test_data.py
```

The tests check your normalization against torchvision's `ToDtype(scale=True)` and `Normalize`, find each cropped image's window in the padded original, and check that every random choice comes from the generator you're given, never from torch's global random state.

<details><summary>Hint: a crop per image</summary>

`torch.nn.functional.pad(images, (padding,) * 4)` pads the last two axes. Draw the offsets with `torch.randint(0, 2 * padding + 1, (n, 2), generator=generator)`. A loop that slices each image, `padded[i, :, r:r + h, c:c + w]`, then `torch.stack`, is clear and fast enough at 128 images a batch; take the offsets as Python numbers for it, with `offsets.tolist()`, and leave them on the CPU. The reference gathers all of them at once with index tensors, which it moves to the images' device.

</details>

### Step 4: the network

Write `SmallCNN`'s `__init__` and `forward` in `model.py`:

```python
class SmallCNN(nn.Module):
    """Three stages of two conv_blocks, each stage closed by a 2-by-2 max pool; then each channel's
    average over the positions left, dropout, and a linear layer to one logit per class.

    The stages have width, 2 * width and 4 * width channels. A 32-by-32 image is 16 by 16 after the
    first stage, 8 by 8 after the second and 4 by 4 after the third. The convolutions have no bias,
    since batch norm's shift does that job. With width 32 and 10 classes the network has 288,746
    weights.
    """

    def __init__(self, width=32, num_classes=10, dropout=0.2):
        """Builds the layers: self.features (the three stages, as one nn.Sequential) and
        self.head (nn.AdaptiveAvgPool2d(1), nn.Flatten(), nn.Dropout(dropout) and the nn.Linear)."""
        raise NotImplementedError("__init__: not written yet (Step 4)")
```

```bash
uv run pytest test_model.py
```

In the docstring, `nn.AdaptiveAvgPool2d(1)` is global average pooling: it averages each channel down to a 1-by-1 map, whatever size it had. `nn.Flatten()` then turns (N, C, 1, 1) into (N, C) for the linear layer.

The tests count your weights (288,746 at width 32, as in the table above), your layers and their settings, and check the two modes: in evaluation mode one image scores the same alone as in a batch, and in training mode dropout makes two passes differ.

### Step 5: the optimizer and the schedule

Write the three functions in `schedule.py`:

```python
def warmup_cosine(step, total_steps, warmup_steps, peak_lr, final_lr=0.0):
    """The learning rate for step (counting from 0): a linear warmup, then a cosine decay.

    During the warmup (step < warmup_steps) the rate climbs in equal parts to peak_lr:
    peak_lr * (step + 1) / warmup_steps. After it, with progress = (step - warmup_steps) /
    (total_steps - warmup_steps), no more than 1, the rate falls along half a cosine wave from
    peak_lr to final_lr: final_lr + (peak_lr - final_lr) * (1 + cos(pi * progress)) / 2.
    Raises ValueError unless 0 <= warmup_steps < total_steps.
    """
    raise NotImplementedError("warmup_cosine: not written yet (Step 5)")
```

```bash
uv run pytest test_schedule.py
```

<details><summary>Hint: a schedule as a multiplier</summary>

`torch.optim.lr_scheduler.LambdaLR(optimizer, f)` sets each group's rate to its starting rate times `f(step)`, at construction (step 0) and after every `scheduler.step()`. With the optimizer made at `peak_lr`, `f = lambda step: warmup_cosine(step, ...) / peak_lr` makes the rate exactly `warmup_cosine(step, ...)`.

</details>

### Step 6: training that can be interrupted

Write `train_epoch`, `evaluate`, `EarlyStopping`'s four methods, `save_checkpoint`, `load_checkpoint` and `fit` in `train.py`. `fit` puts them together:

```python
def fit(model, train, val, config, checkpoint_dir, device="cpu", resume=False, log=print):
    """Trains for config.epochs epochs; returns the history, a list with one dict per epoch.

    train and val are (images, labels) pairs. Make checkpoint_dir, with any missing parents. Move
    the model to device. Build the optimizer (make_optimizer with config.peak_lr, momentum and
    weight_decay), then the scheduler (make_scheduler over config.epochs * batches_per_epoch steps,
    with config.warmup_epochs * batches_per_epoch of warmup, rounded down), where batches_per_epoch =
    len(train labels) // config.batch_size, since training drops the last partial batch; then
    EarlyStopping(config.patience). With resume, and checkpoint_dir/last.pt there: if its "config"
    differs from dataclasses.asdict(config), raise ValueError naming the fields that differ (a
    resume continues the same run; a changed one would mix two schedules); otherwise load it, log
    `resumed after epoch N` (N the epoch it saved), and continue after that epoch; a run that had
    already stopped early trains no more. With resume and no last.pt, start from epoch 1. Without
    resume, delete a last.pt that an older run left, or a crash in the first epoch would resume that run.

    For each epoch e, counting from 1: seed = epoch_seed(config.seed, e); call torch.manual_seed(seed)
    (dropout draws from torch's global state); make the training loader with make_loader(...,
    shuffle=True, seed=seed, drop_last=True) and a torch.Generator().manual_seed(seed + 1) for the
    augmentation; run train_epoch; then evaluate(model, val loader, device, config), whose loader
    isn't shuffled. Append {"epoch", "lr" (the rate after the epoch), "train_loss", "train_acc",
    "val_loss", "val_acc", "seconds"} to the history, and log a line. If the stopper calls it a new
    best, save the model's state_dict to checkpoint_dir/best.pt with write_atomically; then
    save_checkpoint to checkpoint_dir/last.pt; then stop early if stopper.should_stop.

    At the end, load best.pt's weights into the model, so it holds the epoch with the lowest
    validation loss, not the last one. If the stopper has no best (its best is still infinite: every
    validation loss was nan), no epoch saved a best.pt: keep the last epoch's weights.
    """
    raise NotImplementedError("fit: not written yet (Step 6)")
```

```bash
uv run pytest
```

All 21 tests pass. One stops a run as its third epoch begins, resumes it in a fresh model, and requires exactly the weights of a run that never stopped. It also resumes into an empty folder, which starts at epoch 1, refuses to resume a run saved with other settings, and checks that a new run never brings back an older one from the same folder. The checkpoint test watches `os.fsync`, so a save that skips `write_atomically` fails. Another fakes the validation losses to check that `fit` stops on time and ends holding the best epoch's weights; the last trains on the made-up images and needs 95% accuracy on their true labels.

<details><summary>Hint 1: the order in fit</summary>

Build the optimizer, then the scheduler, then the stopper, and only then load a checkpoint into them. Making a `LambdaLR` sets the optimizer's rate to its step-0 value, so a scheduler made after loading would undo the loaded rate.

</details>

<details><summary>Hint 2: evaluate's mode</summary>

Save `was_training = model.training`, call `model.eval()`, score every batch under `torch.no_grad()`, then `model.train(was_training)`. Inside `torch.no_grad()`, PyTorch records no graph, which saves memory and time when nothing will call `backward()`.

</details>

### Step 7: CIFAR-10

```bash
uv run python fetch.py
uv run python experiments.py look
uv run python experiments.py train
```

`fetch.py` downloads the 170 MB archive through torchvision, which checks its MD5, then checks its SHA-256 too; `data/` is in `.gitignore`. `train` takes about 10 minutes on the sandbox's 4-core CPU, with no GPU; on your Mac, `pick_device` chooses MPS, and its time per epoch goes in your notes. `uv run python experiments.py all` runs every table in this chapter, about an hour on the sandbox; each run keeps its checkpoints in `checkpoints/`, so an interrupted experiment resumes. A finished one is read back, not trained again. So after you change the code, or the number of epochs with `EPOCHS`, delete the run's folder first, such as `checkpoints/train/`. Your accuracies will differ a little from the chapter's: the runs are seeded, but other hardware and libraries add up numbers in another order.

## Break it

1. **Assign instead of add.** In `col2im`, write `xp[...] = cols[:, :, i, j]` instead of `+=`. Two tests fail. The first prints a grid of 4s, 6s and 9s, the number of patches covering each pixel, against the all-1 grid you got: `stride 1, padding 1, kernel 3: each pixel should hold the number of patches covering it`. The second compares your gradient with PyTorch's autograd: `dx, config (2, 3, 7, 6, 4, 3, 3, 1, 1)`. Overlapping patches each feed the same pixel, so their gradients must add; assignment keeps only the last patch's share.
2. **Step the schedule once per epoch.** In `train_epoch`, move `scheduler.step()` after the loop. Four tests fail, the first with `200 images in batches of 32 with drop_last: 6 batches, 6 scheduler steps; got 1`. A schedule written in steps but stepped once an epoch stays in its warmup for the whole run, so the last test, which checks the rate after the first and last epochs, fails with `the schedule warms up for int(0.7 * 37) = 25 steps and decays to config.final_lr`.
3. **Score in training mode.** In `evaluate`, leave out `model.eval()`. One test fails: `every batch runs in evaluation mode (model.eval())`. In training mode, batch norm normalizes each batch by its own statistics and updates its running averages with the validation images, and dropout drops units: the score is noisier and lower, as the evalmode experiment measured.
4. **Forget the epoch's seed.** In `fit`, leave out `torch.manual_seed(seed)`. Two tests fail. The first is `the resumed run's history matches the straight run's, epoch for epoch`, with the first difference at epoch 3, the first epoch after the crash (training loss 0.4531 against 0.4485). The second is `call torch.manual_seed(epoch_seed(config.seed, e)) before each epoch, for dropout: expected [3001, 3002, 3003, 3004], got [0, 0, 0, 0]`. The loader and the augmentation have their own seeded generators, but dropout draws from PyTorch's global one, which the resumed run starts from wherever the new process left it.

## Check

**1. A 3-by-3 convolution maps a 16 × 16 × 64 map to 16 × 16 × 128. How many weights does it have, and how many would a dense layer between the same two maps have?**

<details><summary>Answer</summary>

The convolution has 128 × 64 × 3 × 3 = 73,728 weights plus 128 biases: 73,856. The dense layer connects all 16 × 16 × 64 = 16,384 inputs to all 32,768 outputs: about 537 million weights, over 7,000 times as many, and none of them shared between positions, so a pattern learned in one corner is unknown in another.

</details>

**2. A 32-by-32 image goes through a 5-by-5 convolution with stride 2 and padding 2, then a 2-by-2 max pool. What size comes out?**

<details><summary>Answer</summary>

The convolution gives (32 + 2 × 2 - 5) // 2 + 1 = 16, and the pool halves that: 8 by 8. Pooling 16 by 16 in 2-by-2 blocks is the same formula with k = 2 and stride 2: (16 - 2) // 2 + 1 = 8.

</details>

**3. Why does `col2im` add values where patches overlap, instead of writing them?**

<details><summary>Answer</summary>

With stride 1 and a 3-by-3 kernel, an inner pixel sits in 9 patches, so it affected 9 rows of `cols` and, through them, 9 output values. The loss's gradient with respect to that pixel is the sum of what reaches it along all 9 paths, the chain rule's sum over every use, as in Chapter 52. Writing keeps only the last path's share.

</details>

**4. Why does scoring the trained CNN in training mode hurt more with batches of 16 than with batches of 512, and why does it change the model?**

<details><summary>Answer</summary>

In training mode, batch norm normalizes with the batch's own mean and variance instead of the running averages. A batch of 512 has statistics close to the whole set's, so little changes; a batch of 16 has noisy statistics, so each image's features shift with its 15 neighbors. Dropout is on too, removing a fifth of the last layer's inputs at random. And each training-mode pass updates the running averages toward the test batches' statistics, so the model scored afterward, even in evaluation mode, is no longer the one that was trained.

</details>

**5. A run is killed after epoch 7 of 15. Why isn't loading the epoch-7 weights enough to continue it exactly?**

<details><summary>Answer</summary>

The next steps also depend on the optimizer's momentum, a fading sum of past gradients; on the scheduler's step count, without which the warmup starts again at a tiny rate; on the random draws for the shuffle, augmentation and dropout; and on the early stopper's best loss. Weights alone give a run that continues differently, sometimes worse. The lab saves all of them, and seeds each epoch from its number.

</details>

## Hard problems

**1. Kaggle: a wider network on a GPU.** Run the lab in a Kaggle notebook with the T4 accelerator (upload the lab's files; `pick_device` chooses `"cuda"`), with `SmallCNN(width=64)` (1.15 million weights) for 30 epochs. Run the same on your Mac's MPS if it can finish in an evening, and a few epochs on its CPU. Then make a late submission to Kaggle's [CIFAR-10 - Object Recognition in Images](https://www.kaggle.com/competitions/cifar-10) with your model (it needs a free Kaggle account, and the competition's rules accepted, to download its data), reading its data page for the test files' format and size. Done when your write-up has a table of device, seconds per epoch, best validation accuracy and test accuracy, and your leaderboard score.

**2. Fold batch norm into the convolution.** In evaluation mode, batch norm is a fixed scale and shift per channel, so it can be merged into the convolution before it. Write `fold(conv, bn)`, which returns one `nn.Conv2d` with a bias, and a function that folds every block of a trained `SmallCNN`. Done when the folded model's logits on the test set match the original's within 1e-4, and your write-up gives both models' time for a batch of 512 on your CPU.

<details><summary>Answer</summary>

Take γ and β, the learned scale and shift (`bn.weight` and `bn.bias`), and ε, the 1e-5 that keeps the division away from 0 (`bn.eps`). With s = γ / sqrt(running\_var + ε), the folded kernel is each output channel's kernel times its s, and the folded bias is β - running\_mean × s (plus s times the old bias, if there was one). In the sandbox, folding the trained model's six batch norms changed its test logits by at most 1.1e-05 and picked the same class for all 10,000 test images, and a batch of 512 took 216 ms instead of 252 on 4 threads. The saving is about 14%, since batch norm is cheap next to the convolutions. *Inference engines*, programs that only run trained models, such as ONNX Runtime, make this fold themselves when they optimize a model.

</details>

**3. Your convolution inside PyTorch.** Wrap your NumPy `conv2d` and `conv2d_backward` in a `torch.autograd.Function` (a `forward` and a `backward`, each converting tensors to arrays and back). Check it with `torch.autograd.gradcheck` on float64 inputs, replace the first convolution of a `SmallCNN` with it, and train one epoch. Done when gradcheck passes and your write-up compares the epoch's time with the plain network's.

<details><summary>Answer</summary>

`gradcheck` compares your backward pass with finite differences, as Chapter 49's numeric gradient did, so it needs float64 and small inputs, such as 2 images of 3 by 6 by 6. Save what backward needs with `ctx.save_for_backward` or on `ctx`, and return one gradient per input of `forward`, `None` for the stride and padding. In the sandbox, gradcheck passed, and with the NumPy convolution as the first layer a training step took 266 ms against 99 ms for the plain network: about 2.7 times as long. Both are averages over the first 50 steps, startup included; the devices table's 94 to 103 ms leaves out the first 10 steps and the augmentation. The tensors are copied to arrays and back twice a step, and NumPy's im2col is slower than PyTorch's compiled code.

</details>

**4. Find the learning rate.** A *range test* (Smith, 2015) trains for a few hundred steps while raising the rate exponentially, from 1e-4 to 10, and records the loss at each. Plot loss against the rate on a log scale. Done when your write-up picks a peak rate from your plot, explains why, and compares a 15-epoch run at it with the lab's 0.1.

<details><summary>Answer</summary>

The loss stays flat while the rate is too small to matter, falls fastest over a middle range, then shoots up once steps overshoot. The usual pick is a rate a few times below the point where the loss starts rising, inside the steep part. In the sandbox's run, 300 steps from 1e-4 to 10, the smoothed loss fell fastest between about 0.001 and 0.03, stayed near 1.65 from 0.03 to 1.5, and rose past 2 by 4. A loss that's flat over two orders of magnitude is batch norm's doing: it makes the network tolerate a wide range of rates. The lab's 0.1 sits low in that flat range; a pick a few times below the rise, such as 0.3 or 0.5, is defensible, and the 15-epoch comparison tells you whether it pays. The range test's loss also falls because the network learns as it goes, so read its shape, not its exact minimum.

</details>

**5. Design: image search for your notes.** Design search by image for Chapter 36's attachments, following AlgoMaster's [Image Search ML System Design](https://algomaster.io/learn/ml-system-design/design-image-search-system). An image becomes a vector from a pretrained CNN's last layer before its classifier (as the lab's 128 averaged features are), the vectors go into Chapter 42's pgvector index, and a query image's nearest neighbors are the results. Write it with Chapter 39's kit: estimates, the embedding model and its version, how a new model version re-embeds every image, and how you'd measure quality. Done when `checkdoc.mjs` passes and the design answers what happens to search while the vectors are rebuilt.

<details><summary>Answer</summary>

A strong design embeds images in a worker fed by Chapter 36's `attachment.uploaded` events, through Chapter 26's outbox, as Chapter 36's thumbnails are. It stores the model's name and version with each vector, so vectors from two models are never compared, and rebuilds into a new index beside the old one and swaps it in, as Chapter 35's reindex does. It measures recall@k against a labeled set of query and match pairs, as Chapter 44 did for text. A model trained only on CIFAR-10's 32-by-32 classes would embed photos poorly: use one pretrained on a large, varied set and fine-tuned if needed (transfer learning), and measure before choosing.

</details>

## Write-up

In `notes/ch53.md`, write three things. First, how a convolution becomes a matrix product, in your own words, with the shapes of `cols`, the weights and the output for one of your layers. Second, your experiment tables, with your Mac's times per epoch on CPU and MPS, and one sentence under each table on what surprised you. Third, the checkpoint you'd want if your laptop died during epoch 12: what's in it, and why each part is there.

## At work

Find a model your product trains or serves on images, audio or any other input (if none does, any model with a training job).

1. Find whether its serving code puts the model in evaluation mode, or exports it in a format that fixes that (ONNX, Core ML, LiteRT).
2. Find where its input preprocessing (sizes, scaling, normalization statistics) is defined for training and for serving, and whether it's the same code.
3. Find how its training jobs survive an interruption: how often they checkpoint, and what's in a checkpoint.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find training and serving preprocessing that differ, raise it through your team's usual channel, never in this repo.
