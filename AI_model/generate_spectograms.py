import numpy as np
from pathlib import Path
from audio_to_spectogram import ConvertToSpectogram

def RunGeneration():
    learning_raw_keyword = Path("./audio/learning/raw/keyword").glob("*.wav")
    learning_raw_noise = Path("./audio/learning/raw/noise").glob("*.wav")
    learning_raw_speech = Path("./audio/learning/raw/speech").glob("*.wav")

    testing_raw_keyword = Path("./audio/testing/raw/keyword").glob("*.wav")
    testing_raw_noise = Path("./audio/testing/raw/noise").glob("*.wav")
    testing_raw_speech = Path("./audio/testing/raw/speech").glob("*.wav")

    learning_keyword_files_list = [x for x in learning_raw_keyword if x.is_file()]
    learning_noise_files_list = [x for x in learning_raw_noise if x.is_file()]
    learning_raw_files_list = [x for x in learning_raw_speech if x.is_file()]

    testing_keyword_files_list = [x for x in testing_raw_keyword if x.is_file()]
    testing_noise_files_list = [x for x in testing_raw_noise if x.is_file()]
    testing_speech_files_list = [x for x in testing_raw_speech if x.is_file()]

    list_of_all_filelists = [learning_keyword_files_list, learning_noise_files_list, learning_raw_files_list, 
                             testing_keyword_files_list, testing_noise_files_list, testing_speech_files_list]


    for files_list in list_of_all_filelists:
        for file in files_list:
            test_or_learn = file.parent.parent.parent.name
            directory = file.parent.name

            save_path = Path("./audio") / test_or_learn / "spectograms" / directory / f"{file.stem}.npy"

            save_path.parent.mkdir(parents=True, exist_ok=True)

            spectogram = ConvertToSpectogram(file)

            np.save(save_path, spectogram)