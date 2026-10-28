import torch
from sklearn import metrics
import matplotlib.pyplot as plt
import math

import test_prepare_spectograms
from network_definition import SpectogramClassifier

batch_size = 32
device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

def RunModelTesting(mean, std, history=None):
    model = SpectogramClassifier(num_classes=3).to(device)
    model.load_state_dict(torch.load("network_best_parameters.pth"))
    model.eval()

    predictions = []
    labels = []

    total_test_files = test_prepare_spectograms.GetNumberTestingFiles()
    total_steps = math.ceil(total_test_files / batch_size)

    with torch.no_grad():
        for step in range(total_steps):
            input, label = test_prepare_spectograms.GetBatchSpectogramsForTesting(step_index=step, batch_size=batch_size)
            input = (input - mean) / std
            input = input.to(device)
            label = label.to(device)

            classification = model(input)

            _, predicted = torch.max(classification, dim=1)
            predictions.extend(predicted.cpu().tolist())
            labels.extend(label.cpu().tolist())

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

    f_eval, (ax_cm, ax_tbl) = plt.subplots(1, 2, figsize=(11, 4.8), dpi=300)
    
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
    
    f_eval.tight_layout()
    f_eval.savefig("macierz_i_metryki.svg", format='svg', bbox_inches='tight')
    plt.close(f_eval)

    if history is not None:
        epochs_range = range(1, len(history['train_loss']) + 1)
        
        f_train, (ax_l, ax_a, ax_lr) = plt.subplots(1, 3, figsize=(15, 4.5), dpi=300)
        
        ax_l.plot(epochs_range, history['train_loss'], label='Zbiór treningowy', color='#1f77b4', linewidth=2)
        ax_l.plot(epochs_range, history['eval_loss'], label='Zbiór walidacyjny', color='#ff7f0e', linewidth=2)
        ax_l.set_title("a) Przebieg funkcji straty", fontsize=11, fontweight='bold', pad=8)
        ax_l.set_xlabel("Epoka", fontsize=10)
        ax_l.set_ylabel("Wartość straty", fontsize=10)
        ax_l.grid(True, linestyle='--', alpha=0.5)
        ax_l.legend(loc='upper right', framealpha=0.9)

        ax_a.plot(epochs_range, history['train_acc'], label='Zbiór treningowy', color='#2ca02c', linewidth=2)
        ax_a.plot(epochs_range, history['eval_acc'], label='Zbiór walidacyjny', color='#d62728', linewidth=2)
        ax_a.set_title("b) Krzywa dokładności", fontsize=11, fontweight='bold', pad=8)
        ax_a.set_xlabel("Epoka", fontsize=10)
        ax_a.set_ylabel("Dokładność [%]", fontsize=10)
        ax_a.grid(True, linestyle='--', alpha=0.5)
        ax_a.legend(loc='lower right', framealpha=0.9)

        ax_lr.plot(epochs_range, history['lr'], color='#9467bd', linewidth=2)
        ax_lr.set_title("c) Współczynnik uczenia", fontsize=11, fontweight='bold', pad=8)
        ax_lr.set_xlabel("Epoka", fontsize=10)
        ax_lr.set_ylabel("Wartość współczynnika", fontsize=10)
        ax_lr.ticklabel_format(axis='y', style='sci', scilimits=(0, 0))
        ax_lr.grid(True, linestyle='--', alpha=0.5)

        f_train.tight_layout()
        f_train.savefig("krzywe_uczenia.svg", format='svg', bbox_inches='tight')
        plt.close(f_train)

    if history is not None:
        f_all = plt.figure(figsize=(15, 9), dpi=300)
        gs = f_all.add_gridspec(2, 6, hspace=0.35, wspace=0.4)
        ax1 = f_all.add_subplot(gs[0, 0:3])
        ax2 = f_all.add_subplot(gs[0, 3:6])
        ax3 = f_all.add_subplot(gs[1, 0:2])
        ax4 = f_all.add_subplot(gs[1, 2:4])
        ax5 = f_all.add_subplot(gs[1, 4:6])
        
        display_confusion_matrix.plot(ax=ax1, cmap='viridis', colorbar=True)
        ax1.set_title("Macierz pomyłek", fontsize=11, fontweight='bold')
        ax1.set_xlabel("Klasa przewidziana", fontsize=10)
        ax1.set_ylabel("Klasa rzeczywista", fontsize=10)

        ax2.axis('off')
        table_plot = ax2.table(cellText=table, loc='center', cellLoc='center', colWidths=[0.45, 0.35])
        table_plot.scale(1.2, 2.0)
        table_plot.set_fontsize(11)
        ax2.set_title("Metryki końcowe", fontsize=11, fontweight='bold', pad=20)

        epochs_range = range(1, len(history['train_loss']) + 1)
        ax3.plot(epochs_range, history['train_loss'], label='Zbiór treningowy', color='blue', linewidth=2)
        ax3.plot(epochs_range, history['eval_loss'], label='Zbiór walidacyjny', color='orange', linewidth=2)
        ax3.set_title("Przebieg funkcji straty", fontsize=10, fontweight='bold')
        ax3.set_xlabel("Epoka")
        ax3.set_ylabel("Wartość straty")
        ax3.grid(True, linestyle='--', alpha=0.6)
        ax3.legend()

        ax4.plot(epochs_range, history['train_acc'], label='Zbiór treningowy', color='blue', linewidth=2)
        ax4.plot(epochs_range, history['eval_acc'], label='Zbiór walidacyjny', color='green', linewidth=2)
        ax4.set_title("Krzywa dokładności", fontsize=10, fontweight='bold')
        ax4.set_xlabel("Epoka")
        ax4.set_ylabel("Dokładność [%]")
        ax4.grid(True, linestyle='--', alpha=0.6)
        ax4.legend()

        ax5.plot(epochs_range, history['lr'], color='purple', linewidth=2)
        ax5.set_title("Współczynnik uczenia", fontsize=10, fontweight='bold')
        ax5.set_xlabel("Epoka")
        ax5.set_ylabel("Wartość współczynnika")
        ax5.ticklabel_format(axis='y', style='sci', scilimits=(0, 0))
        ax5.grid(True, linestyle='--', alpha=0.6)

        f_all.savefig("Learning_Report.svg", format='svg', bbox_inches='tight')
        plt.close(f_all)
