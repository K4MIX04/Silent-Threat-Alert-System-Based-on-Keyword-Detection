from pathlib import Path
import random
import numpy as np
import tensorflow.lite as tflite
import tensorflow as tf

random.seed(173)

mean, std = np.load("./normalization_stats.npy")

quant_keyword_path = Path("./audio/learning/spectograms/keyword").glob("*.npy")
quant_noise_path = Path("./audio/learning/spectograms/noise").glob("*.npy")
quant_speech_path = Path("./audio/learning/spectograms/speech").glob("*.npy")

quantization_spectograms = []

quantization_keyword_spectograms = random.sample([x for x in quant_keyword_path if x.is_file()], 100)
quantization_noise_spectograms = random.sample([x for x in quant_noise_path if x.is_file()], 100)
quantization_speech_spectograms = random.sample([x for x in quant_speech_path if x.is_file()], 100)

quantization_spectograms.extend((np.load(x).astype(np.float32) - mean)/std for x in quantization_keyword_spectograms)
quantization_spectograms.extend((np.load(x).astype(np.float32) - mean)/std for x in quantization_noise_spectograms)
quantization_spectograms.extend((np.load(x).astype(np.float32) - mean)/std for x in quantization_speech_spectograms)

for i in range(len(quantization_spectograms)):
    spec = np.squeeze(quantization_spectograms[i])
    spec = np.expand_dims(spec, axis=-1)
    quantization_spectograms[i] = np.expand_dims(spec, axis=0)

def GetRepresentiveDataset():
    for spectogram in quantization_spectograms:
        yield [spectogram.astype(np.float32)]

# parametry kwantyzacji
converter = tflite.TFLiteConverter.from_saved_model("saved_model")
converter.optimizations = [tflite.Optimize.DEFAULT]
converter.representative_dataset = GetRepresentiveDataset
converter.target_spec.supported_ops = [tflite.OpsSet.TFLITE_BUILTINS_INT8]
converter.inference_input_type = tf.int8
converter.inference_output_type = tf.int8

tflite_quant_model = converter.convert()

with open("model_int8.tflite", "wb") as f:
    f.write(tflite_quant_model)


interpreter = tf.lite.Interpreter(model_path="model_int8.tflite")
interpreter.allocate_tensors()
input_details = interpreter.get_input_details()[0]

print(f"Skala wejścia: {input_details['quantization_parameters']['scales'][0]}")
print(f"Punkt zerowy wejścia: {input_details['quantization_parameters']['zero_points'][0]}")
print(f"Typ danych wejścia: {input_details['dtype']}")