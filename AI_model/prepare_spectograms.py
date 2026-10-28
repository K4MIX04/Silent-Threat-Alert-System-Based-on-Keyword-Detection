from pathlib import Path
import random
import numpy as np
import torch

learning_keyword_files_list = []
learning_noise_files_list = []
learning_speech_files_list = []

evaluation_keyword_files_list = []
evaluation_noise_files_list = []
evaluation_speech_files_list = []


def InitAllSpectogramsToRAM():
    global learning_keyword_files_list, learning_noise_files_list, learning_speech_files_list
    global evaluation_keyword_files_list, evaluation_noise_files_list, evaluation_speech_files_list

    keyword_path = Path("./audio/learning/spectograms/keyword").glob("*.npy")
    noise_path = Path("./audio/learning/spectograms/noise").glob("*.npy")
    speech_path = Path("./audio/learning/spectograms/speech").glob("*.npy")

    random.seed(173)

    learning_keyword_files_list = [x for x in keyword_path if x.is_file()]
    learning_noise_files_list = [x for x in noise_path if x.is_file()]
    learning_speech_files_list = [x for x in speech_path if x.is_file()]
    random.shuffle(learning_keyword_files_list)
    random.shuffle(learning_noise_files_list)
    random.shuffle(learning_speech_files_list)

    evaluation_keyword_files_list = random.sample(learning_keyword_files_list, int(np.floor(0.2 * len(learning_keyword_files_list))))
    for element in evaluation_keyword_files_list:
        learning_keyword_files_list.remove(element)

    evaluation_noise_files_list = random.sample(learning_noise_files_list, int(np.floor(0.2 * len(learning_noise_files_list))))
    for element in evaluation_noise_files_list:
        learning_noise_files_list.remove(element)

    evaluation_speech_files_list = random.sample(learning_speech_files_list, int(np.floor(0.2 * len(learning_speech_files_list))))
    for element in evaluation_speech_files_list:
        learning_speech_files_list.remove(element)

    learning_keyword_spectograms = [torch.from_numpy(np.load(x)).float() for x in learning_keyword_files_list]
    learning_noise_spectograms = [torch.from_numpy(np.load(x)).float() for x in learning_noise_files_list]
    learning_speech_spectograms = [torch.from_numpy(np.load(x)).float() for x in learning_speech_files_list]
    evaluation_keyword_spectograms = [torch.from_numpy(np.load(x)).float() for x in evaluation_keyword_files_list]
    evaluation_noise_spectograms = [torch.from_numpy(np.load(x)).float() for x in evaluation_noise_files_list]
    evaluation_speech_spectograms = [torch.from_numpy(np.load(x)).float() for x in evaluation_speech_files_list]
    return learning_keyword_spectograms, learning_noise_spectograms, learning_speech_spectograms, evaluation_keyword_spectograms, evaluation_noise_spectograms, evaluation_speech_spectograms

def GetNumberEvaluationFiles():
    return len(evaluation_speech_files_list) + len(evaluation_noise_files_list) + len(evaluation_keyword_files_list)

def GetNumberLearningFiles():
    return len(learning_speech_files_list) + len(learning_noise_files_list) + len(learning_keyword_files_list)

def GetBatchSpectogramsForLearning(learning_keyword_spectograms, learning_noise_spectograms, learning_speech_spectograms, Batch_size = 32):
    returned_spectograms = []
    returned_labels = []

    random_spectogram = random.sample(learning_noise_spectograms, int(np.floor(Batch_size/3)))
    returned_spectograms.extend(random_spectogram) 
    returned_labels.extend([1] * int(np.floor(Batch_size/3)))
    
    random_spectogram = random.sample(learning_keyword_spectograms, int(np.floor(Batch_size/3)))
    returned_spectograms.extend(random_spectogram)
    returned_labels.extend([0] * int(np.floor(Batch_size/3)))
    
    random_spectogram = random.sample(learning_speech_spectograms, int((Batch_size - (2*np.floor(Batch_size/3)))))
    returned_spectograms.extend(random_spectogram)
    returned_labels.extend([2] * int((Batch_size - (2*np.floor(Batch_size/3)))))

    return torch.stack(returned_spectograms), torch.tensor(returned_labels)

def GetBatchSpectogramsForEvaluation(evaluation_keyword_spectograms, evaluation_noise_spectograms, evaluation_speech_spectograms, Batch_size=32):
    returned_spectograms = []
    returned_labels = []
    
    random_spectogram = random.sample(evaluation_noise_spectograms, int(np.floor(Batch_size/3)))
    returned_spectograms.extend(random_spectogram) 
    returned_labels.extend([1] * int(np.floor(Batch_size/3)))
        
    random_spectogram = random.sample(evaluation_keyword_spectograms, int(np.floor(Batch_size/3)))
    returned_spectograms.extend(random_spectogram)
    returned_labels.extend([0] * int(np.floor(Batch_size/3)))
        
    random_spectogram = random.sample(evaluation_speech_spectograms, int((Batch_size - (2*np.floor(Batch_size/3)))))
    returned_spectograms.extend(random_spectogram)
    returned_labels.extend([2] * int((Batch_size - (2*np.floor(Batch_size/3)))))
    
    return torch.stack(returned_spectograms), torch.tensor(returned_labels)