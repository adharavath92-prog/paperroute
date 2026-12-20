from pathlib import Path
import hashlib, urllib.request

for l in Path("models.sha256").read_text().splitlines():
    expected, name = l.split()
    folder, filename = name.split("/")
    target = Path("models") / name
    if folder == "mini":
        repo = "sentence-transformers/all-MiniLM-L6-v2"
        if filename.endswith(".onnx"):
            filename = "onnx/" + filename
    else:
        repo = "PaddlePaddle/" + folder
    if target.exists() and hashlib.sha256(target.read_bytes()).hexdigest() == expected:
        continue
    url = "https://huggingface.co/" + repo + "/resolve/main/" + filename
    with urllib.request.urlopen(url, timeout=180) as res:
        content = res.read()
    if hashlib.sha256(content).hexdigest() != expected:
        raise ValueError(
            "Model version changed. Review before updating manifest: " + url
        )
    target.parent.mkdir(exist_ok=True, parents=True)
    target.write_bytes(content)
