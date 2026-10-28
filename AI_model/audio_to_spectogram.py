import numpy as np
import librosa

mel_filters = np.load("./mel_filters.npy")

def ConvertToSpectogram(file_path):
    epsilon = 1e-7

    frame_length = 512
    hop_size = 128
    sampling_rate = 16000
    audio, _ = librosa.load(file_path, sr=sampling_rate, mono=True)

    if len(audio) < (196 * hop_size + frame_length):
        audio = np.pad(audio, (0, (196 * hop_size + frame_length) - len(audio)))
        

    hanning_window = np.hanning(frame_length)

    log_mel_spectogram = np.ndarray((40, 197), dtype=np.float32)

    for i in range(197):
        frame = audio[(i*hop_size):(i*(hop_size)+frame_length)]
        frame_windowed = frame * hanning_window

        fourier = np.fft.rfft(frame_windowed)
        energy = np.abs(fourier) ** 2
        
        mels = mel_filters @ energy

        for j in range(0, 40):
            log_mel_spectogram[j][i] = 10 * np.log10(mels[j] + epsilon)

    return log_mel_spectogram.reshape(1, 40, 197)