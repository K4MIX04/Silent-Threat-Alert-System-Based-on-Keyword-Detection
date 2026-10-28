#include <TFLiteMicro_ArduinoESP32S3.h>
#include "driver/i2s.h"
#include "mel_filters.h"
#include <string.h>
#include "esp_dsp.h"
#include <math.h>
#include "model.h"
#include "NimBLEDevice.h"
#include "esp_heap_caps.h"
#include <new>

// IMPORTANT NOTE!
// make sure you have enabled OPI PSRAM in settings

// pins used in project
// A0 - GPIO_NUM_1 - SCK INMP441
// A2 - GPIO_NUM_3 - WS INMP441
// A4 - GPIO_NUM_5 - SD INMP441
// A8 - GPIO_NUM_7 - Battery voltage divider input

SET_LOOP_TASK_STACK_SIZE(16 * 1024);

// this parameter is determined experimentallu and has impact on whole system 
// so it should be chosen with consideration
const float decision_threshold = 75.0f;

// parameters below were calculated globally from spectrograms used during model training
// it fastens calculations and protects from numerical error 
const float MEAN = -49.37f;
const float STD = 14.45f;

float single_frame[512];
int16_t hop_samples[128];
int8_t counter_first_time = 0;
bool frame_filled = false;
float hann_window[512];
float epsilon = 1e-7;
int16_t column_counter = 0;
int8_t additional_columns_counter = 0;

float (*spectrogram)[197] = nullptr;
float (*inference_spectrogram)[197] = nullptr;

//since whole model takes up to 159 KB of so RAM 165 KB are reserved for it
constexpr int kTensorArenaSize = 165 * 1024;
uint8_t* tensor_arena = nullptr;

alignas(16) static uint8_t s_interp_buf[4096];

SemaphoreHandle_t xInferenceSemaphore = NULL;

bool BLE_connected = false;
uint8_t battery_percent = 100;
volatile uint8_t alarm_active = 0;
volatile unsigned long alarm_registered_time = 0;
volatile unsigned long alarm_activated_time = 0;
unsigned long last_battery_update = 0;

unsigned long advertising_start_time = 0;
bool is_advertising = false;

const tflite::Model* model = nullptr;
tflite::MicroInterpreter* interpreter = nullptr;
TfLiteTensor* model_input = nullptr;
TfLiteTensor* model_output = nullptr;

NimBLECharacteristic* pAlarmCharacteristic = nullptr;
NimBLECharacteristic* pBatteryCharacteristic = nullptr;

enum State{
  STATE_IDLE,
  STATE_PENDING,
  STATE_ALARM
};

volatile State currentState = STATE_IDLE;

void BatteryUpdate();

// handling BLE connection and disconnection 
class ServerCallbacks : public NimBLEServerCallbacks {
  public:
    void onConnect(NimBLEServer* pServer, NimBLEConnInfo& connInfo) override {
      BLE_connected = true;
      is_advertising = false;

      //connecting resets all variables to make sure no trash is being stored after restarting
      counter_first_time = 0;
      frame_filled = false;
      column_counter = 0;
      additional_columns_counter = 0;

      BatteryUpdate();
    }
    void onDisconnect(NimBLEServer* pServer, NimBLEConnInfo& connInfo, int reason){
      BLE_connected = false;
      
      NimBLEDevice::getAdvertising()->start();
      advertising_start_time = millis();
      is_advertising = true;
    }
};

// handling alarm cancellation from app
class CharacteristicCallbacks : public NimBLECharacteristicCallbacks {
  public:
    void onWrite(NimBLECharacteristic* pCharacteristic, NimBLEConnInfo& connInfo) override {
      if (currentState == STATE_PENDING){
        alarm_active = 0;
        uint8_t val = 0;
        if (pAlarmCharacteristic) {
          pAlarmCharacteristic->setValue(&val, 1);
          pAlarmCharacteristic->notify();
        }
        currentState = STATE_IDLE;
      }
  }
};

// microphone driver, make sure to use the same driver as device used for recording 
void InitI2S(){
  i2s_config_t i2s_config = {
    .mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX),
    .sample_rate = 16000,
    .bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT,
    .channel_format = I2S_CHANNEL_FMT_ONLY_LEFT,
    .communication_format = I2S_COMM_FORMAT_STAND_I2S,
    .intr_alloc_flags = ESP_INTR_FLAG_LEVEL1,
    .dma_buf_count = 8,
    .dma_buf_len = 1024,
    .use_apll = false,
    .tx_desc_auto_clear = false,
    .fixed_mclk = 0
  };
  i2s_pin_config_t pin_config = {
    .bck_io_num = 1,
    .ws_io_num = 3,
    .data_out_num = I2S_PIN_NO_CHANGE,
    .data_in_num = 5
  };

  i2s_driver_install(I2S_NUM_0, &i2s_config, 0, NULL);
  i2s_set_pin(I2S_NUM_0, &pin_config);
  i2s_zero_dma_buffer(I2S_NUM_0);
}

void CalculateSingleSpectrogramColumn(const float* frame, float* column){
  static float fourier[1024];

  for (int i = 0; i < 512; i++){
    fourier[2 * i] = frame[i] * hann_window[i];
    fourier[2 * i + 1] = 0.0f;
  }
  dsps_fft2r_fc32(fourier, 512);
  dsps_bit_rev2r_fc32(fourier, 512);

  static float power_spectrum[257];
  
  for (int i = 0; i < 257; i++){
    power_spectrum[i] = (fourier[2 * i] * fourier[2 * i]) + (fourier[2 * i + 1] * fourier[2 * i + 1]);
  }
  dspm_mult_f32(&mel_filterbanks[0][0], power_spectrum, column, 40, 257, 1);

  for (int i = 0; i < 40; i++){
    column[i] = (10 * log10f(column[i] + epsilon) - MEAN) / STD;
  }
}

void BatteryUpdate(){
  uint16_t sum_raw_values = 0;
  float battery_voltage = 0.0f;

  for (int i = 0; i < 10; i++){
    sum_raw_values = sum_raw_values + analogReadMilliVolts(GPIO_NUM_7);
  }

  // equation for reading battery percentage simplified
  battery_voltage = (((sum_raw_values / 5.0f) - 3300.0f) / 9.0f);

  if (battery_voltage > 100.0f){
    battery_voltage = 100.0f;
  }

  if (battery_voltage < 0.0f){
    battery_voltage = 0.0f;
  }

  battery_percent = static_cast<uint8_t>(battery_voltage);

  if(BLE_connected && pBatteryCharacteristic != nullptr){
    pBatteryCharacteristic->setValue(&battery_percent, 1);
    pBatteryCharacteristic->notify();
  }
}

// infering model is performed on core 0 due to the time required for execution ~130-140 ms 
void TaskInference(void *pvParameters){
  for (;;){
    if (xInferenceSemaphore != NULL && xSemaphoreTake(xInferenceSemaphore, portMAX_DELAY) == pdTRUE){
      if (currentState == STATE_IDLE && model_input != nullptr && interpreter != nullptr){
        // input quantization
        float input_scale = model_input->params.scale;
        int input_zero_point = model_input->params.zero_point;
        float* raw_spectrogram = &inference_spectrogram[0][0];

        float invert_division = 1.0f / input_scale;

        for (int i = 0; i < 40 * 197; i++){
          int q = roundf(raw_spectrogram[i] * invert_division) + input_zero_point;
          if(q > 127) q = 127;
          if(q < -128) q = -128;
          model_input->data.int8[i] = (int8_t)q;
        }

        interpreter->Invoke();

        // output dequantization
        float output_scale = model_output->params.scale;
        int output_zero_point = model_output->params.zero_point;
        float logits[3];

        for (int i = 0; i < 3; i++){
          logits[i] = (model_output->data.int8[i] - output_zero_point) * output_scale;
        }

        //softmax
        float max_logit = fmaxf(logits[0], fmaxf(logits[1], logits[2]));
        float sum_exp = 0.0f;
        float best_val = -1.0f;
        int best_idx = -1;

        for (int i = 0; i < 3; i++){
          float e = expf(logits[i] - max_logit);
          sum_exp += e;
          if (e > best_val){
            best_val = e;
            best_idx = i;
          }
        }
        float confidence = (best_val/sum_exp) * 100.0f;

        //decision
        if (best_idx == 0 && (confidence >= decision_threshold)){
          alarm_registered_time = millis();
          alarm_active = 1;
          uint8_t val = 1;
          if (pAlarmCharacteristic) {
            pAlarmCharacteristic->setValue(&val, 1);
            pAlarmCharacteristic->notify();
          }
          currentState = STATE_PENDING;
        }
      }
    }
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}

void setup() {
  //alocation in PSRAM
  if (psramInit()) {
    spectrogram = (float (*)[197]) ps_malloc(40 * 197 * sizeof(float));
    inference_spectrogram = (float (*)[197]) ps_malloc(40 * 197 * sizeof(float));
  }
  else {
    return;
  }
  // making sure that NN will get internal SRAM
  tensor_arena = (uint8_t*) heap_caps_aligned_alloc(16, kTensorArenaSize, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);

  if (tensor_arena == nullptr) {
    return;
  }

  model = tflite::GetModel(nn_model);

  if (model == nullptr || model->version() != TFLITE_SCHEMA_VERSION){
    Serial.printf("Model provided is schema version %d not equal to supported version %d.", model->version(), TFLITE_SCHEMA_VERSION);
    return;
  }

  static tflite::MicroMutableOpResolver<8> resolver;
  resolver.AddConv2D();
  resolver.AddMaxPool2D();
  resolver.AddMean();
  resolver.AddReshape();
  resolver.AddFullyConnected();
  resolver.AddPad();

  interpreter = new (s_interp_buf) tflite::MicroInterpreter(model, resolver, tensor_arena, kTensorArenaSize);

  if (interpreter->AllocateTensors() != kTfLiteOk) {
    return;
  }

  model_input = interpreter->input(0);
  model_output = interpreter->output(0);

  InitI2S();
  dsps_wind_hann_f32(hann_window, 512);
  dsps_fft2r_init_fc32(NULL, 512);

  // BLE Section
  NimBLEDevice::init("SGuard P-1");
  NimBLEServer *pServer = NimBLEDevice::createServer();
  pServer->setCallbacks(new ServerCallbacks());

  // serivces
  NimBLEService *pBatteryService = pServer->createService(NimBLEUUID((uint16_t)0x180F));
  NimBLEService *pAlarmService = pServer->createService("bd17ebc0-e331-487f-b295-1ff3966e3861");

  // characteristics
  pBatteryCharacteristic = pBatteryService->createCharacteristic(NimBLEUUID((uint16_t)0x2A19), NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY);
  pAlarmCharacteristic = pAlarmService->createCharacteristic("b6c9570f-977c-499d-9246-907b87d91701", NIMBLE_PROPERTY::NOTIFY | NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR);

  pAlarmCharacteristic->setCallbacks(new CharacteristicCallbacks);

  pBatteryService->start();
  pAlarmService->start();
  uint8_t init_alarm = 0;
  pAlarmCharacteristic->setValue(&init_alarm, 1);

  NimBLEAdvertising *pAdvertising = NimBLEDevice::getAdvertising();

  // advertisement 
  NimBLEAdvertisementData advData;
  advData.setFlags(BLE_HS_ADV_F_DISC_GEN | BLE_HS_ADV_F_BREDR_UNSUP);
  advData.addServiceUUID("bd17ebc0-e331-487f-b295-1ff3966e3861");
  pAdvertising->setAdvertisementData(advData);

  // scan data
  NimBLEAdvertisementData scanData;
  scanData.setName("SGuard P-1");
  scanData.addServiceUUID(NimBLEUUID((uint16_t)0x180F));
  pAdvertising->setScanResponseData(scanData);

  pAdvertising->enableScanResponse(true);
  pAdvertising->start();

  advertising_start_time = millis();
  is_advertising = true;

  xInferenceSemaphore = xSemaphoreCreateBinary();
  xTaskCreatePinnedToCore(TaskInference, "TaskInference", 16384, NULL, 1, NULL, 0);
}

void loop() {
  // when no device connects within 1 minute since powering on everything is stopped and esp goes to deep sleep 
  // it was implemented to make sure that forgetting to physically turn off the device wont drain whole battery
  if (!BLE_connected){
    if(is_advertising && (millis() - advertising_start_time >= 60000UL)){
      i2s_stop(I2S_NUM_0);
      i2s_driver_uninstall(I2S_NUM_0);

      esp_deep_sleep_start();
    }

    delay(100);
    return;
  }

  size_t bytes_read = 0;
  i2s_read(I2S_NUM_0, hop_samples, 256, &bytes_read, portMAX_DELAY);

  // dealing with new column
  if (bytes_read == 256){

    if (counter_first_time <= 3){
      for (int i = 0; i < 128; i++){
        single_frame[(counter_first_time * 128 + i)] = (float)hop_samples[i] / 32768.0f;
      }
      if (counter_first_time == 3){
        frame_filled = true;
      }
      counter_first_time = counter_first_time + 1;
    }

    else {
      memmove(single_frame, &single_frame[128], 384 * sizeof(float));
      for (int i = 0; i < 128; i++){
        single_frame[384 + i] = (float)hop_samples[i] / 32768.0f;
      }
      frame_filled = true;
    }
  }

  if (frame_filled){
    float new_column[40];
    CalculateSingleSpectrogramColumn(single_frame, new_column);

    //dealing with first time filling the spectrogram
    if(column_counter < 197){
      for (int i = 0; i < 40; i++){
        spectrogram[i][column_counter] = new_column[i];
      }
      column_counter = column_counter + 1;
    }
    //coping with sliding spectogram 
    else{
      if (additional_columns_counter == 0){
        for (int i = 0; i < 40; i++){
          memmove(spectrogram[i], &spectrogram[i][24], 173 * sizeof(float));
        }
      }

      for (int i = 0; i < 40; i++){
        spectrogram[i][173 + additional_columns_counter] = new_column[i];
      }

      //launching Invoke on core 0
      if (additional_columns_counter == 23){
        memcpy(inference_spectrogram, spectrogram, 40 * 197 * sizeof(float));
        if (xInferenceSemaphore != NULL) {
          xSemaphoreGive(xInferenceSemaphore);
        }
        additional_columns_counter = 0;
      }
      else{
        additional_columns_counter = additional_columns_counter + 1;
      }
    }
    frame_filled = false;
  }


  switch(currentState){
    //IDLE is empty since moving launch of Invoke function to core 0
    case STATE_IDLE:
      break;

    case STATE_PENDING:
      if ((millis() - alarm_registered_time >= 10000)){
        alarm_active = 2;
        uint8_t val = 2;
        if (pAlarmCharacteristic) {
          pAlarmCharacteristic->setValue(&val, 1);
          pAlarmCharacteristic->notify();
        }
        alarm_activated_time = millis();
        currentState = STATE_ALARM;
      }
      break;

    case STATE_ALARM:
      if (millis() - alarm_activated_time >= 60000UL){
        alarm_active = 0;
        uint8_t val = 0;
        if (pAlarmCharacteristic) {
          pAlarmCharacteristic->setValue(&val, 1);
          pAlarmCharacteristic->notify();
        }
        currentState = STATE_IDLE;
      }
      break;
  }

  if (last_battery_update == 0 || (millis() - last_battery_update >= 50000UL)){
    BatteryUpdate();
    last_battery_update = millis();
  }
}