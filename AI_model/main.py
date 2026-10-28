import torch
import torch.nn as nn
import torch.optim as opt
from pathlib import Path
import numpy as np

from network_definition import SpectogramClassifier
from generate_spectograms import RunGeneration
from test_run_procedure import RunModelTesting
from calculate_mean_std import CalculateAllSpectogramsMeanAndStd
import prepare_spectograms

device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

epochs = 50
learning_rate = 0.001
generate_spectograms = True
batch_size = 64
run_tests = True

criterium = nn.CrossEntropyLoss(label_smoothing=0.08)
model = SpectogramClassifier(num_classes=3).to(device)
optimizer = opt.AdamW(model.parameters(), lr=learning_rate, weight_decay=1e-3)
scheduler = opt.lr_scheduler.CosineAnnealingLR(optimizer, T_max=epochs, eta_min=1e-5)

if generate_spectograms:
    RunGeneration()

(learning_keyword_spectograms, learning_noise_spectograms, learning_speech_spectograms, evaluation_keyword_spectograms, 
evaluation_noise_spectograms, evaluation_speech_spectograms) = prepare_spectograms.InitAllSpectogramsToRAM()

if not Path("./normalization_stats.npy").exists():
    CalculateAllSpectogramsMeanAndStd(learning_keyword_spectograms, learning_noise_spectograms, learning_speech_spectograms)

mean, std = np.load("./normalization_stats.npy")

learning_steps = prepare_spectograms.GetNumberLearningFiles() // batch_size
evaluation_steps = prepare_spectograms.GetNumberEvaluationFiles() // batch_size
best_result = float('inf')

history = {
    'train_loss': [],
    'train_acc': [],
    'eval_loss': [],
    'eval_acc': [],
    'lr': []
}

for epoch in range(epochs):
    train_well_predicted = 0
    train_all_predictions = 0
    loss_across_training = 0.0

    for step in range(learning_steps):
        input, label = prepare_spectograms.GetBatchSpectogramsForLearning(learning_keyword_spectograms, learning_noise_spectograms, learning_speech_spectograms, Batch_size=batch_size)
        input = (input - mean)/std
        input = input.to(device)
        label = label.to(device)

        optimizer.zero_grad()
        classification = model(input)
        loss = criterium(classification, label)
        loss.backward()
        optimizer.step()

        loss_across_training += loss.item()

        _, predictions = torch.max(classification, dim=1)
        for index, element in enumerate(predictions):
            if element == label[index]:
                train_well_predicted += 1
            train_all_predictions += 1
        
    avg_loss = loss_across_training / learning_steps
    accuracy = 100.0 * (train_well_predicted/train_all_predictions)

    history['train_loss'].append(avg_loss)
    history['train_acc'].append(accuracy)

    model.eval()

    with torch.no_grad():
        eval_well_predicted = 0
        eval_all_predictions = 0
        loss_across_evaluation = 0.0

        for eval_step in range(evaluation_steps):
            eval_input, eval_label = prepare_spectograms.GetBatchSpectogramsForEvaluation(evaluation_keyword_spectograms, evaluation_noise_spectograms, evaluation_speech_spectograms, Batch_size=batch_size)
            eval_input = (eval_input - mean)/std
            eval_input = eval_input.to(device)
            eval_label = eval_label.to(device)
            eval_classification = model(eval_input)
            eval_loss = criterium(eval_classification, eval_label)

            loss_across_evaluation += eval_loss.item()

            _, predictions = torch.max(eval_classification, dim=1)
            for index, element in enumerate(predictions):
                if element == eval_label[index]:
                    eval_well_predicted += 1
                eval_all_predictions += 1

        avg_loss = loss_across_evaluation / evaluation_steps
        accuracy = 100.0 * (eval_well_predicted/eval_all_predictions)

        history['eval_loss'].append(avg_loss)
        history['eval_acc'].append(accuracy)
        history['lr'].append(optimizer.param_groups[0]['lr'])

        print(f'Epoch: {epoch+1}, Accuracy: {accuracy}, Loss: {avg_loss}')

        if avg_loss < best_result:
            best_result = avg_loss
            torch.save(model.state_dict(), "network_best_parameters.pth")

        model.train()
        scheduler.step()

if run_tests:
    RunModelTesting(mean, std, history=history)