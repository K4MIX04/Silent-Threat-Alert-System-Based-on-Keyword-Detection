from sklearn import metrics
import matplotlib.pyplot as plt
import math
import tensorflow as tf
import numpy as np

import test_prepare_spectograms

mean, std = np.load("./normalization_stats.npy")

batch_size = 1

total_test_files = test_prepare_spectograms.GetNumberTestingFiles()
total_steps = math.ceil(total_test_files / batch_size)

interpreter = tf.lite.Interpreter(model_path="model_int8.tflite")
interpreter.allocate_tensors()
input_details = interpreter.get_input_details()[0]
output_details = interpreter.get_output_details()[0]

predictions = []
labels = []

for step in range(total_steps):
    input, label = test_prepare_spectograms.GetBatchSpectogramsForTesting(step_index=step, batch_size=batch_size)
    input = input.numpy()
    input = (input - mean) / std
    input = np.squeeze(input)
    input = np.expand_dims(input, axis=-1)
    input = np.expand_dims(input, axis=0)
    input = np.clip(np.round(input/0.022726014256477356) - 65, -128, 127).astype(np.int8)

    interpreter.set_tensor(input_details['index'], input)
    interpreter.invoke()
    outputs = interpreter.get_tensor(output_details['index'])
    predictions.append(np.argmax(outputs))
    labels.append(label.item())

confusion_matrix = metrics.confusion_matrix(labels, predictions)
    
class_names = ['Słowo kluczowe', 'Szum tła', 'Inna mowa']
    
display_confusion_matrix = metrics.ConfusionMatrixDisplay(
    confusion_matrix=confusion_matrix, 
    display_labels=class_names
)

accuracy = metrics.accuracy_score(labels, predictions)
precision = metrics.precision_score(labels, predictions, average='macro')
recall = metrics.recall_score(labels, predictions, average='macro')
f_score = metrics.f1_score(labels, predictions, average='macro')


table = [
    ['Dokładność', f"{accuracy:.3f}"], 
    ['Precyzja', f"{precision:.3f}"], 
    ['Czułość', f"{recall:.3f}"], 
    ['Miara F1', f"{f_score:.3f}"]
]

f_quant, (ax_cm, ax_tbl) = plt.subplots(1, 2, figsize=(11, 4.8), dpi=300)
    
display_confusion_matrix.plot(ax=ax_cm, cmap='viridis', colorbar=True)
ax_cm.set_title("Macierz pomyłek", fontsize=11, fontweight='bold', pad=10)
ax_cm.set_xlabel("Klasa przewidziana", fontsize=10)
ax_cm.set_ylabel("Klasa rzeczywista", fontsize=10)

ax_tbl.axis('off')
table_plot = ax_tbl.table(
    cellText=table, 
    loc='center', 
    cellLoc='center',
    colWidths=[0.45, 0.35]
)
table_plot.scale(1.1, 2.2)
table_plot.set_fontsize(11)
ax_tbl.set_title("Metryki końcowe klasyfikatora", fontsize=11, fontweight='bold', pad=15)
    
f_quant.tight_layout()
f_quant.savefig("macierz_i_metryki_int8.svg", format='svg', bbox_inches='tight')
plt.close(f_quant)