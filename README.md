# Silent Threat Alert System Based on Keyword Detection in Spoken Language

This repository contains the complete implementation (hardware, embedded firmware, machine learning pipeline, and mobile application) of my Engineering Thesis project at **AGH University of Krakow** (Faculty of Electrical Engineering, Automatics, Computer Science and Biomedical Engineering).

The system is a wearable, voice-activated personal safety device. It continuously listens for a specific keyword ("stop") using an on-device quantized Convolutional Neural Network running on an **ESP32-S3**. Upon detection, it triggers an emergency workflow via BLE on a paired Android smartphone, allowing for silent SMS dispatch with live GPS coordinates after a 10-second cancellation window.


## Prototype & Screenshots
### Finished Device
<img src="img/finished_device.jpeg" alt="Assembled Device" width="400">

### Assembled PCB Inside Casing
<img src="img/zmontowane_urzadzenie.png" alt="Assembled PCB" width="600">

### 3D Printed Case Project
<img src="img/zlozenie_do_pracy.png" alt="Enclosure" width="600">

### Mobile App
<table>
  <tr>
    <td align="center" valign="middle">
      <img src="img/ekran_glowny.jpg" alt="Main Screen" width="300">
    </td>
    <td align="center">
      <img src="img/ekran_telefonu.jpg" alt="Second Screen" width="300">
      <br><br>
      <img src="img/wykryty_alarm.jpg" alt="Settings Screen" width="300">
    </td>
  </tr>
</table>

---

## Hardware Specification

- **Microcontroller:** Seeed Studio XIAO ESP32-S3
- **Microphone:** INMP441 (MEMS microphone via I2S interface)
- **Battery:** 3.7V 650 mAh Li-Po cell (charged via on-board USB-C)
- **Battery Monitor:** Symmetrical voltage divider ($2 \times 100\text{ k}\Omega$) with a $100\text{ nF}$ RC low-pass filter
- **Custom PCB:** 2-layer FR-4 board ($60 \times 40\text{ mm}$)
- **Enclosure:** 3-part modular casing designed in Autodesk Inventor and 3D printed in PLA

---

## NN & DSP

**Audio Acquisition:** 
   - 16 kHz sampling rate, 16-bit mono PCM via I2S DMA.

**Preprocessing:** 
   - 512-sample frames (32 ms) with a hop size of 128 samples (8 ms).
   - Hanning windowing to prevent spectral leakage.
   - 512-point RFFT yielding 257 discrete power spectrum bins ($0 - 8000\text{ Hz}$).
   - 40-channel triangular Mel filterbank ($85\text{ Hz} - 8000\text{ Hz}$) with Slaney area normalization.
   - Decibel log compression and global Z-score standardization ($\mu = -49.37\text{ dB}$, $\sigma = 14.45\text{ dB}$).
   - Final input shape: `(1, 40, 197)` representing a 1.6-second sliding observation window.

**CNN Architecture:**
   - 4 sequential blocks: `Conv2D(3x3) -> BatchNorm -> ReLU -> MaxPool2D(2x2)`.
   - Feature channels: $1 \rightarrow 16 \rightarrow 32 \rightarrow 64 \rightarrow 128$. (First conv layer uses `stride=2` for immediate $4\times$ spatial compression).
   - Head: `AdaptiveAvgPool2D(1x1)` + `Dropout(0.3)` + `Linear(128, 3)`.

**Quantization & Acceleration:**
   - Exported from PyTorch $\rightarrow$ ONNX $\rightarrow$ TensorFlow Lite INT8 (Post-Training Quantization with 300 calibration samples).
   - Converted to C byte array (`model.h`).
   - Unquantized FP32 latency on ESP32: **~10.8 s** $\rightarrow$ Quantized INT8 with ESP-NN vector extensions: **~140 ms**.


## Repository Structure

```text
├── AI_Model/           # Python scripts for audio processing, PyTorch training, and quantization
├── Firmware_SGuard/    # C++ firmware for the wearable ESP32-S3 device
├── Firmware_Recorder/  # Firmware for the standalone data acquisition rig (I2S to SD card)
├── Hardware/           # PCB designs and 3D enclosure models
└── Mobile_App/         # React Native companion Android app
```

## How to Build and Run

### 1. Python

#### Pre-Packaged Dataset & Privacy Note:
To ensure immediate reproducibility and evaluation out-of-the-box, this repository **already includes the complete dataset of precomputed 1.6-second `.npy` Log-Mel spectrograms** (matching the numbers presented in the thesis):
- `audio/learning/spectograms/` — Complete training dataset (keywords, background speech, and ambient noise).
- `audio/testing/spectograms/` — Independent evaluation dataset (600 balanced test samples).

> **Note on Raw Audio:** Raw `.wav` audio recordings were omitted from the repository to keep the download size lightweight and preserve acoustic privacy. All mathematical feature matrices (`.npy`) required to train, evaluate, and quantize the network are included directly.

---

#### Quick Start (Immediate Training):
Because the preprocessed spectrograms and global statistics (`normalization_stats.npy`) are already provided, you can **immediately train the model** without performing raw data preprocessing:

```bash
python main.py
```

#### Required Python Libraries:
- `torch` (PyTorch)
- `numpy`
- `librosa`
- `scikit-learn`
- `matplotlib`
- `onnx`
- `onnx2tf`
- `tensorflow`

#### Run order:

1. **Train Model & Generate Learning Report:**<br>
   Train the CNN over 50 epochs using AdamW, Cosine Annealing, and Label Smoothing. The best weights are saved to `network_best_parameters.pth`, and the training curves along with the confusion matrix are exported as a report:
   ```bash
   python main.py
   ```

2. **Export PyTorch Model to ONNX:**<br>
    Load the trained .pth checkpoint and exports the network architecture into a frozen ONNX graph (`esp_model.onnx`):
    ```bash
   python generate_esp_nn_model.py
   ```

3. **Convert ONNX to TensorFlow SavedModel:**<br>
    Use **onnx2tf** tool to generate the float32 saved_model/ folder:
    ```bash
   onnx2tf -i esp_model.onnx --tflite_backend tf_converter -osd
   ```

4. **Quantize Model to INT8:**<br>
    Reads the saved_model/ directory and applies Post-Training Quantization with representative calibration data, producing the lightweight `model_int8.tflite`:
    ```bash
   python quantization.py
   ```

5. **Verify Accuracy & Generate C++ Header:**<br>
    (Optional) Evaluate the INT8 model against the test dataset to verify that quantization loss is negligible:
    ```bash
   python test_after_quantization.py
    ```

   Convert `model_int8.tflite` into the C++ byte array header `model.h` (ready for embedding directly into the ESP32 firmware):
   ```bash
   python generate_quantized_esp_nn_model.py
   ```

### 2. ESP32-S3 Firmware Setup (Arduino IDE)

The firmware is developed for the **Seeed Studio XIAO ESP32S3** board using the Arduino framework.

#### Step 1: Install ESP32 Board Package

1. In Arduino IDE, go to **File -> Preferences**.
2. Add the official Espressif board manager URL to **Additional Boards Manager URLs**:
   ```text
   https://raw.githubusercontent.com/espressif/arduino-esp32/gh-pages/package_esp32_index.json
   ```
3. Open Tools -> Board -> Boards Manager..., search for esp32 by Espressif Systems, and install newest version

#### Step 2: Configure Board Settings

- **Board:** XIAO_ESP32S3<br>
- **USB CDC On Boot:**	Enabled<br>
- **CPU Frequency:**	240MHz (WiFi)<br>
- **Flash Size:**	8MB<br>
- **PSRAM:**	OPI PSRAM

#### Step 3: Install required libraries

Install the following dependencies according to their installation method:

1. **Via Arduino Library Manager (Sketch -> Include Library -> Manage Libraries...):**
   - NimBLE-Arduino (by h2zero)
   - esp-dsp (by Espressif Systems) 
2. **Manual Installation (from GitHub as .ZIP):**
   - TFLiteMicro_ArduinoESP32S3 (by Siderius):
      1. Download the repository as a ZIP from: 
            ```text
            https://www.google.com/url?sa=E&q=https%3A%2F%2Fgithub.com%2Fj-siderius%2FTFLiteMicro_ArduinoESP32S3
            ```
      2. In Arduino IDE, go to Sketch -> Include Library -> Add .ZIP Library... and select the downloaded file.

#### Step 3: Install required libraries

Make sure the following header files (generated from the Python pipeline) are placed in the same folder as `Firmware_SGuard.ino`:
- `mel_filters.h`
- `model.h`

Connect the board via USB-C, select the active COM port in Tools -> Port, and click Upload

### 3. Mobile Application

The mobile application is developed using **React Native** and **TypeScript**, targeting Android devices.

#### Option A: Direct Installation
If you just want to run the app on an Android phone without setting up the React Native build environment:
1. Go to the [Releases](../../releases/latest) tab in this repository.
2. Download the latest `SGuard.apk` file.
3. Install the APK on your Android device (ensure *"Install unknown apps"* permission is granted in Android settings).

#### Option B: Building from Source

##### Prerequisites:
- **Node.js** (v18 or later) & **npm**
- **Java Development Kit** (JDK 17)
- **Android Studio** with Android SDK platform tools (API 31+ / 33+)
- **A physical Android smartphone** with USB Debugging enabled (an emulator cannot emulate real BLE scanning or send physical cellular SMS).

##### Installation & Build Steps:

1. **Navigate to the app directory:**
   ```bash
   cd Mobile_App
   ```
2. **Install JavaScript dependencies:**
   ```bash
   npm install
   ```
3. **Connect your physical Android smartphone via USB and verify it is detected:**
   ```bash
   adb devices
   ```
4. **Start the Metro Bundler in a separate terminal:**
   ```bash
   npx react-native start
   ```
5. **Build and install the debug build on the device:**
   ```bash
   npx react-native run-android
   ```

---

### First Launch & Permissions Setup:
Upon first opening the application, accept the required Android system permissions:
- **Location:** ACCESS_FINE_LOCATION
- **SMS:** SEND_SMS
- **Nearby Devices / Bluetooth:** BLUETOOTH_CONNECT & BLUETOOTH_SCAN

**Important:** Tap the Settings gear icon on the top right of the dashboard to configure your Emergency Contact Phone Number. Alerts cannot be dispatched without a saved recipient number.

## How it works
1. **System Startup & Pairing:**  
   Turn on the wearable SGuard device using the slide switch. Open the Android app, pair with `SGuard P-1` over BLE, and enter the static PIN (`120204`) if needed.
2. **Background Listening:**  
   The device continuously listens to ambient audio via the I2S MEMS microphone, calculating 40-band Mel spectrograms every 8 ms on Core 1 of the ESP32-S3.
3. **Keyword Detection:**  
   Every 192 ms, the quantized CNN model performs inference on Core 0 (~140 ms latency). When the keyword *"stop"* is spotted with confidence $\ge 75\%$, a BLE notification is dispatched to the smartphone.
4. **10-Second Cancellation Window:**  
   The phone triggers tactile vibration and launches a foreground emergency alert with a 10-second countdown. The user can cancel a false alarm directly from the lock screen notification or the app interface.
5. **Silent Emergency Dispatch:**  
   If the countdown expires without cancellation, the app silently retrieves the smartphone's hybrid GPS location and dispatches an emergency SMS containing a Google Maps link to the preconfigured contact.