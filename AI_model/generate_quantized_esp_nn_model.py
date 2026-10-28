with open("model_int8.tflite", "rb") as f:
    tflite_bytes = f.read()

with open("model.h", "w") as f:
    f.write("#pragma once\n\n")
    f.write(f"const unsigned int nn_model_len = {len(tflite_bytes)};\n\n")
    f.write("alignas(16) const unsigned char nn_model[] = {\n  ")
    for i, byte in enumerate(tflite_bytes):
        f.write(f"0x{byte:02x}, ")
        if (i + 1) % 12 == 0:
            f.write("\n  ")
    f.write("\n};\n")