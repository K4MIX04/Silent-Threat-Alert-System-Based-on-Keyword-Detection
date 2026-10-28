#include <Arduino.h>
#include <SD.h>
#include <SPI.h>
#include <driver/i2s.h>

// pinout for SD card reader
#define SD_CS   44  // D7
#define SPI_SCK 7   // D8
#define SPI_MISO 8  // D9
#define SPI_MOSI 9  // D10

// pinout for INMP441
#define I2S_SCK 2   // D1
#define I2S_WS  3   // D2
#define I2S_SD  4   // D3

// recording parameters
#define SAMPLE_RATE 16000
#define RECORD_TIME_SECONDS 300
#define I2S_PORT I2S_NUM_0

File file;
char current_filename[32];
const int headerSize = 44;

// 16000 samples * 2 bytes/sample * 300 seconds = 9 600 000 bytes
const uint32_t EXPECTED_DATA_SIZE = SAMPLE_RATE * 2 * RECORD_TIME_SECONDS;
uint32_t bytes_written = 0;

// searching for free number of recording on SD card
void generateNextFilename() {
  for (int i = 0; i < 1000; i++) {
    sprintf(current_filename, "/REC_%03d.wav", i);
    if (!SD.exists(current_filename)) {
      break;
    }
  }
  Serial.println(current_filename);
}

// generating header 
void writeWAVHeader(File f, uint32_t sampleRate, uint32_t byteRate, uint32_t dataSize) {
  byte header[headerSize];
  uint32_t fileSize = dataSize + 36;

// RIFF identificator
  header[0] = 'R'; header[1] = 'I'; header[2] = 'F'; header[3] = 'F';

// file size in Little Endaian 
  header[4] = (byte)(fileSize & 0xFF); 
  header[5] = (byte)((fileSize >> 8) & 0xFF);
  header[6] = (byte)((fileSize >> 16) & 0xFF); 
  header[7] = (byte)((fileSize >> 24) & 0xFF);

// WAVE identifiactor
  header[8] = 'W'; 
  header[9] = 'A'; 
  header[10] = 'V'; 
  header[11] = 'E';

// start of data block
  header[12] = 'f'; 
  header[13] = 'm'; 
  header[14] = 't'; 
  header[15] = ' ';

// block describing data has 16 bytes
  header[16] = 16; 
  header[17] = 0; 
  header[18] = 0; 
  header[19] = 0;

// uncompressed sound
  header[20] = 1; 
  header[21] = 0; 

// number of channels
  header[22] = 1; 
  header[23] = 0;

// sample rate
  header[24] = (byte)(sampleRate & 0xFF); 
  header[25] = (byte)((sampleRate >> 8) & 0xFF);
  header[26] = (byte)((sampleRate >> 16) & 0xFF); 
  header[27] = (byte)((sampleRate >> 24) & 0xFF);

// byterate
  header[28] = (byte)(byteRate & 0xFF); 
  header[29] = (byte)((byteRate >> 8) & 0xFF);
  header[30] = (byte)((byteRate >> 16) & 0xFF); 
  header[31] = (byte)((byteRate >> 24) & 0xFF);

// 2 bytes per second
  header[32] = 2; 
  header[33] = 0; 

// 16 bits per sample
  header[34] = 16; 
  header[35] = 0;

// identificator data start
  header[36] = 'd'; 
  header[37] = 'a'; 
  header[38] = 't'; 
  header[39] = 'a';

// data size 4 bytes 
  header[40] = (byte)(dataSize & 0xFF); 
  header[41] = (byte)((dataSize >> 8) & 0xFF);
  header[42] = (byte)((dataSize >> 16) & 0xFF); 
  header[43] = (byte)((dataSize >> 24) & 0xFF);

  f.seek(0);
  f.write(header, headerSize);
}

// INMP441 start
void setup_i2s() {
  i2s_config_t i2s_config = {
    .mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX),
    .sample_rate = SAMPLE_RATE,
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
    .bck_io_num = I2S_SCK,
    .ws_io_num = I2S_WS,
    .data_out_num = I2S_PIN_NO_CHANGE,
    .data_in_num = I2S_SD
  };

  i2s_driver_install(I2S_PORT, &i2s_config, 0, NULL);
  i2s_set_pin(I2S_PORT, &pin_config);
  i2s_zero_dma_buffer(I2S_PORT);
}

// new file
void startNewFile() {
  generateNextFilename();
  
  file = SD.open(current_filename, FILE_WRITE);
  if (!file) {
    return;
  }
  
  byte emptyHeader[headerSize] = {0};
  file.write(emptyHeader, headerSize);
  bytes_written = 0;
}

void setup() {
  SPI.begin(SPI_SCK, SPI_MISO, SPI_MOSI, SD_CS);
  if (!SD.begin(SD_CS)) {
    return;
  }
  
  setup_i2s();
  
  startNewFile();
}

void loop() {
  uint8_t i2s_read_buff[1024];
  size_t bytes_read = 0;
  
  i2s_read(I2S_PORT, (void*)i2s_read_buff, sizeof(i2s_read_buff), &bytes_read, portMAX_DELAY);
  
  // SD saving
  if (bytes_read > 0) {
    file.write(i2s_read_buff, bytes_read);
    bytes_written += bytes_read;
  }

  if (bytes_written >= EXPECTED_DATA_SIZE) {

    uint32_t byteRate = SAMPLE_RATE * 2; 
    writeWAVHeader(file, SAMPLE_RATE, byteRate, bytes_written);
    file.close();
    
    startNewFile();
  }
}