"""Hard problem 1, sandbox check: the ranker in ONNX through skl2onnx, against scikit-learn.

    LAB=<a copy of the lab, with MovieLens fetched> OUT=onnx-out python export_ranker.py

Exports the experiments' ranker, scores the test window's candidates with onnxruntime and with
scikit-learn, and prints the file's size, the largest difference, and the share of users whose top
10 changed. Then the same for a ranker trained on features rounded to float32, and a float64 export.
"""
import os
import sys

sys.argv = ["x"]
sys.path.insert(0, os.environ.get("LAB", "."))
import numpy as np  # noqa: E402
import onnxruntime as ort  # noqa: E402
from skl2onnx import to_onnx  # noqa: E402

import experiments as E  # noqa: E402
import pipeline  # noqa: E402
from ranker import build_rows, candidate_lists, fit_ranker, rerank  # noqa: E402
from split import truth, window  # noqa: E402

OUT = os.environ.get("OUT", "onnx-out")
os.makedirs(OUT, exist_ok=True)
ranker, rows, stage = E.trained()
data, t_label, t_test = E.windows()
want = truth(window(data, end=t_test), window(data, start=t_test))
users = sorted(want)
sources, mf_score, tower_score = pipeline.scorers(stage, users)
cands = candidate_lists(users, sources, stage.seen, pipeline.SETTINGS["candidates"])
X, _, row_users, row_items = build_rows(cands, stage.user_states, stage.item_states, t_test, mf_score, tower_score, want)
X32 = X.astype(np.float32)


def onnx_scores(model, name, dtype=np.float32):
    onx = to_onnx(model, X[:1].astype(dtype), options={"zipmap": False})
    path = f"{OUT}/{name}.onnx"
    with open(path, "wb") as f:
        f.write(onx.SerializeToString())
    session = ort.InferenceSession(path)
    out = session.run(None, {session.get_inputs()[0].name: X.astype(dtype)})
    return out[1][:, 1].astype(np.float64), os.path.getsize(path)


def top10s_changed(a, b):
    ta, tb = rerank(a, row_users, row_items, 10), rerank(b, row_users, row_items, 10)
    return sum(ta[u] != tb[u] for u in ta) / len(ta)


print(f"{len(X):,} test candidates, {len(set(row_users.tolist()))} users, onnxruntime {ort.__version__}")
for name, model in [("ranker", ranker), ("ranker-float32", fit_ranker(rows[0].astype(np.float32).astype(np.float64),
                                                                     rows[1]))]:
    got, size = onnx_scores(model, name)
    sk = model.predict_proba(X)[:, 1]
    sk32 = model.predict_proba(X32.astype(np.float64))[:, 1]
    print(f"{name}: {size:,} bytes; ONNX against scikit-learn: max difference {np.abs(got - sk).max():.2g}, "
          f"top 10 changed for {top10s_changed(got, sk):.1%} of users; against scikit-learn on the same rows "
          f"rounded to float32: max difference {np.abs(got - sk32).max():.2g}")
try:
    onnx_scores(ranker, "ranker-float64", np.float64)
    print("a float64 export loaded")
except Exception as e:  # noqa: BLE001
    print(f"a float64 export: {type(e).__name__}: {str(e)[:300]}")
