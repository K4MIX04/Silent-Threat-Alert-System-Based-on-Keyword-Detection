import numpy as np
import matplotlib.pyplot as plt

lowest_frequency = 85
highest_frequency = 8000
mel_bands = 40
sampling_freuency = 2 * highest_frequency
samples_in_frame = 512

def freq_to_mel_convertion(frequency):
    return (2595 * np.log10(1 + (frequency/700)))

def mel_to_freq_convertion(mels):
    return (700 * (np.power(10, (mels/2595)) - 1))

def calculate_bin_number(frequency_points):
    bin_width = sampling_freuency / samples_in_frame
    bin_float = frequency_points / bin_width
    return int(np.round(bin_float))

lowest_mel = freq_to_mel_convertion(lowest_frequency)
highest_mel = freq_to_mel_convertion(highest_frequency)

mel_points = np.linspace(lowest_mel, highest_mel, mel_bands+2)
freq_points = np.vectorize(mel_to_freq_convertion)(mel_points)

mel_bins = np.vectorize(calculate_bin_number)(freq_points)

mel_filters = np.zeros((mel_bands, int(samples_in_frame/2 + 1)))

for i in range(mel_bands):
    triangle_start = mel_bins[i]
    triangle_center = mel_bins[i+1]
    triangle_end = mel_bins[i+2]
    frequency_width = freq_points[i+2] - freq_points[i]

    a = np.float32(1/(triangle_center - triangle_start))
    for k in range((triangle_center-triangle_start)+1):
        mel_filters[i][triangle_start+k] = np.float32(k * a * 2/frequency_width)

    a = 1/(triangle_end - triangle_center)
    for k in range(((triangle_end - triangle_center)), -1, -1):
        mel_filters[i][triangle_end-k] = np.float32(k * a * 2/frequency_width)

np.save("mel_filters.npy", mel_filters)
plt.plot(mel_filters.T)
plt.show()

string = ""

with open("./mel_filters.h", "w") as file:
    file.write("#pragma once\n\n")
    file.write("const float mel_filterbanks[40][257] = {\n")
    for i in range(mel_bands):
        file.write("{")
        for j in range(int(samples_in_frame/2 + 1)):
            file.write(str(mel_filters[i][j]))
            if j != int(samples_in_frame/2):
                file.write("f, ")
            else:
                file.write("f")
        if i != mel_bands-1:        
            file.write("},\n")
        else:
            file.write("}\n")
    file.write("};")