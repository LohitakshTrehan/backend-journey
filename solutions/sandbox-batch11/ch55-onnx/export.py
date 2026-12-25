"""Hard problem 1, sandbox check: export the user tower to ONNX, and write what Node needs."""
import json, os, sys
sys.argv = ["x"]
sys.path.insert(0, os.environ.get("LAB", "."))
import numpy as np, torch
import experiments as E
from towers import tower_scores

OUT = os.environ.get("OUT", "onnx-out")
ranker, rows, stage = E.trained()
data, t_label, t_test = E.windows()
model = stage.towers.eval()
known_users = set(stage.mf_users)


class UserTower(torch.nn.Module):
    def __init__(self, towers):
        super().__init__()
        self.towers = towers

    def forward(self, ids, feats):
        return self.towers.user_vectors(ids, feats)


batch = torch.export.Dim("batch", min=1, max=1024)
example = (torch.tensor([1, 0]), torch.from_numpy(stage.ufeat[[1, 2]]))
program = torch.onnx.export(UserTower(model), example, f"{OUT}/user_tower.onnx", input_names=["ids", "feats"],
                            output_names=["vectors"], external_data=False, dynamic_shapes={"ids": {0: batch}, "feats": {0: batch}})
all_items = np.arange(stage.ifeat.shape[0])
item_ids = np.array([i if i in stage.known_items else 0 for i in all_items])
with torch.no_grad():
    iv = model.item_vectors(torch.from_numpy(item_ids), torch.from_numpy(stage.ifeat)).numpy()
json.dump({"items": iv.tolist(), "ufeat": stage.ufeat.tolist(), "known": sorted(known_users)}, open(f"{OUT}/vectors.json", "w"))
test = E.window(data, start=t_test)
users = sorted(set(test.user.tolist()))
warm = [u for u in users if u in known_users][:10]
cold = [u for u in users if u not in known_users][:10]
scores = tower_scores(model, warm + cold, known_users, stage.ufeat, stage.ifeat, stage.known_items)
expected = {}
for u, row in zip(warm + cold, scores):
    order = [i for i in np.lexsort((np.arange(len(row)), -row)).tolist() if i != 0][:50]
    expected[u] = order
json.dump({"warm": warm, "cold": cold, "expected": expected}, open(f"{OUT}/expected.json", "w"))
print("onnx bytes", os.path.getsize(f"{OUT}/user_tower.onnx"), "vectors.json bytes", os.path.getsize(f"{OUT}/vectors.json"))
print("files", os.listdir(OUT))
