import torch
import numpy as np

def CalculateAllSpectogramsMeanAndStd(learning_keyword_spectograms, learning_noise_spectograms, learning_speech_spectograms):
    all_learning_spectograms = learning_speech_spectograms + learning_noise_spectograms + learning_keyword_spectograms
    all_learning_spectograms_cat = torch.cat(all_learning_spectograms, dim=0)
    mean = torch.mean(all_learning_spectograms_cat)
    std = torch.std(all_learning_spectograms_cat)

    np.save("./normalization_stats.npy", [mean.item(), std.item()])