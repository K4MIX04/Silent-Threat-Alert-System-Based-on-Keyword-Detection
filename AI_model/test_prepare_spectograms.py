from pathlib import Path
import numpy as np
import torch

testing_keyword_path = Path("./audio/testing/spectograms/keyword").glob("*.npy")
testing_noise_path = Path("./audio/testing/spectograms/noise").glob("*.npy")
testing_speech_path = Path("./audio/testing/spectograms/speech").glob("*.npy")

all_test_samples = []

for p in testing_keyword_path:
    if p.is_file():
        all_test_samples.append((p, 0))

for p in testing_noise_path:
    if p.is_file():
        all_test_samples.append((p, 1))

for p in testing_speech_path:
    if p.is_file():
        all_test_samples.append((p, 2))

def GetNumberTestingFiles():
    return len(all_test_samples)

def GetBatchSpectogramsForTesting(step_index, batch_size=32):
    start_idx = step_index * batch_size
    end_idx = min(start_idx + batch_size, len(all_test_samples))
    
    batch_items = all_test_samples[start_idx:end_idx]
    
    spectograms = [torch.from_numpy(np.load(item[0])).float() for item in batch_items]
    labels = [item[1] for item in batch_items]

    return torch.stack(spectograms), torch.tensor(labels)