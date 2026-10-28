import torch 

from network_definition import SpectogramClassifier

input_tensor = torch.rand((1, 1, 40, 197), dtype=torch.float32)
model = SpectogramClassifier(num_classes=3)

model.load_state_dict(torch.load("network_best_parameters.pth", weights_only=True))
model.eval()

torch.onnx.export(
    model, 
    input_tensor,
    "esp_model.onnx",
    opset_version=13,
    input_names=["input"],
    output_names=["output"]
)