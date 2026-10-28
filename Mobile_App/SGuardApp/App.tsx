import {View, Text, StyleSheet, TouchableOpacity, Image, Linking, Modal, Vibration, Alert, PermissionsAndroid, BackHandler, 
  StatusBar, TextInput, AppState, Platform} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import React, {useEffect, useRef, useState} from 'react';
import HistoryScreen from './HistoryScreen';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Geolocation from '@react-native-community/geolocation';
import { SendDirectSms } from 'react-native-send-direct-sms';
import notifee, {AndroidImportance, EventType} from '@notifee/react-native'
import { BleManager, Device } from 'react-native-ble-plx';
import {decode, encode} from 'base-64'

const sleep = (ms: number) => new Promise((resolve: any) => setTimeout(resolve, ms));

export type AlarmItem = {
    id: string;
    date: string;
    time: string;
    status: string;
    latitude: number;
    longitude: number;
  };

const BATTERY_SERVICE_UUID = '180f';
const BATTERY_CHARACTERISTIC_UUID = '2a19';

const ALARM_SERVICE_UUID = 'bd17ebc0-e331-487f-b295-1ff3966e3861';
const ALARM_CHARACTERISTIC_UUID = 'b6c9570f-977c-499d-9246-907b87d91701';

const BLEManager = new BleManager();

let activeBLEDevice: Device | null = null;


const saveAlarmDirectlyToStorage = async (lat: number, lng: number, alarmStatus: 'Aktywowany' | 'Anulowany' = 'Aktywowany') => {
  try {
    const newAlarm: AlarmItem = {
      id: Date.now().toString(),
      date: new Date().toLocaleDateString('pl-PL'),
      time: new Date().toLocaleTimeString('pl-PL'),
      status: alarmStatus,
      latitude: lat,
      longitude: lng,
    };

    const existingData = await AsyncStorage.getItem('@sguard_alarms');
    const alarmsList: AlarmItem[] = existingData ? JSON.parse(existingData) : [];

    const updatedAlarms = [newAlarm, ...alarmsList];

    await AsyncStorage.setItem('@sguard_alarms', JSON.stringify(updatedAlarms));
  } catch (e) {}
};

const dispatchBackgroundEmergencySms = () => {
  return new Promise<void>(async (resolve) => {
    try {
      const savedContact = await AsyncStorage.getItem('@sguard_contact');
      let fullNumber: string | null = null;

      if (savedContact) {
        const contact = JSON.parse(savedContact);
        const cleanNumber = contact.number?.replace(/\D/g, '');
        if (cleanNumber && cleanNumber.length >= 9) {
          fullNumber = `${contact.prefix?.trim() || '+48'}${cleanNumber}`;
        }
      }

      Geolocation.getCurrentPosition(
        async (position) => {
          await saveAlarmDirectlyToStorage(position.coords.latitude, position.coords.longitude);
          if (fullNumber) {
            const message = `SGuard ALARM! Moja pozycja:\nhttps://maps.google.com/?q=${position.coords.latitude},${position.coords.longitude}`;
            SendDirectSms(fullNumber, message).catch(() => {});
          }
          resolve();
        },
        async () => {
          await saveAlarmDirectlyToStorage(0, 0);
          if (fullNumber) {
            const message = `SGuard ALARM! Wykryto zagrozenie, brak pozycji GPS.`;
            SendDirectSms(fullNumber, message).catch(() => {});
          }
          resolve();
        },
        { enableHighAccuracy: false, timeout: 20000, maximumAge: 5000 }
      );
    } catch (e) {
      resolve();
    }
  });
};

notifee.registerForegroundService((notification) => {
  return new Promise(async () => {
    if (notification.android?.channelId !== 'sguard_emergency') {
      return new Promise(() => {});
    }

    if (notification.android?.channelId !== 'sguard_emergency') {
      return;
    }

    await AsyncStorage.setItem('@alarm_cancelled', 'false');
    let cancelled = false;

    const endTimeStr = await AsyncStorage.getItem('@alarm_end_time');
    const endTime = endTimeStr ? parseInt(endTimeStr, 10) : Date.now() + 10000;

    while (true){
      const isCancelled = await AsyncStorage.getItem('@alarm_cancelled');
      if (isCancelled === 'true') {
        cancelled = true;
        break;
      }

      const remainingSec = Math.ceil((endTime - Date.now()) / 1000);

      if (remainingSec <= 0) {
        break;
      }

      await notifee.displayNotification({
        id: 'sguard_service',
        title: '⚠️ WYKRYTO ZAGROŻENIE!',
        body: `Pozostało ${remainingSec}s do wysłania SOS! Dotknij, aby anulować.`,
        android: {
          channelId: 'sguard_emergency',
          asForegroundService: true,
          ongoing: true,
          pressAction: { id: 'default' },
          actions: [
            {
              title: '🛑 ANULUJ ALARM',
              pressAction: { id: 'cancel_alarm' },
            },
          ],
        },
      });

      await sleep(1000);
    }

    const finalCancelCheck = await AsyncStorage.getItem('@alarm_cancelled');
    if (!cancelled && finalCancelCheck !== 'true') {
      Vibration.cancel();

      await dispatchBackgroundEmergencySms();

      await AsyncStorage.setItem('@alarm_triggered_in_bg', 'true');

      await notifee.displayNotification({
        id: 'sguard_service',
        title: '🛡️ SGuard P-1',
        body: 'Ochrona aktywna - aplikacja czuwa w tle',
        android: {
          channelId: 'sguard_monitoring',
          asForegroundService: true,
          ongoing: true,
          pressAction: { id: 'default' },
        },
      });
    }
  });
});

notifee.onBackgroundEvent(async ({ type, detail }) => {
  if (type === EventType.ACTION_PRESS && detail.pressAction?.id === 'cancel_alarm') {
    Vibration.cancel();
    await AsyncStorage.setItem('@alarm_cancelled', 'true');

    if (activeBLEDevice) {
      try {
        const zeroBase64 = encode(String.fromCharCode(0));
        await activeBLEDevice.writeCharacteristicWithoutResponseForService(
          ALARM_SERVICE_UUID,
          ALARM_CHARACTERISTIC_UUID,
          zeroBase64
        );
      } catch (e) {}
    }

    await saveAlarmDirectlyToStorage(0, 0, 'Anulowany');

    await notifee.displayNotification({
      id: 'sguard_service',
      title: '🛡️ SGuard P-1',
      body: 'Ochrona aktywna - aplikacja czuwa w tle',
      android: {
        channelId: 'sguard_monitoring',
        asForegroundService: true,
        ongoing: true,
        pressAction: { id: 'default' },
      },
    });
  }
});


export const openMapsLocation = (lattitude: number, longitude: number) => {
    const url = `https://www.google.com/maps/search/?api=1&query=${lattitude},${longitude}`;
    Linking.openURL(url);
  }

function App() {
  type StatusType = 'nasłuchiwanie' | 'alarm' | 'cooldown' | 'nieaktywny';

  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [connectedDevice, setConnectedDevice] = useState<Device | null>(null)
  const [status, setStatus] = useState<StatusType>('nieaktywny');

  const manualDisconnect = useRef(false);
  const alarmTimeoutRef = useRef<any>(null);

  {/*Obsługa BLE */}
  const scanAndConnect = async () =>{

    const state = await BLEManager.state();
    if (state !== 'PoweredOn'){
      try {
        await BLEManager.enable();
      } catch (error) {
        return;
      }
    }

    const devices = await BLEManager.connectedDevices([ALARM_SERVICE_UUID]);

    if(devices.length > 0){
      const device = devices[0];
      activeBLEDevice = device;
          setConnectedDevice(device);
          setDeviceName(device.name || 'SGuard P-1');
          setStatus('nasłuchiwanie');
          try {
            device.monitorCharacteristicForService(ALARM_SERVICE_UUID, ALARM_CHARACTERISTIC_UUID, async (error, characteristic) =>{
              if(characteristic?.value){
                const alarmState = decode(characteristic.value).charCodeAt(0);

                if (alarmState === 1){
                  triggerAlarm();
                }
                else if (alarmState === 2){
                  setStatus('cooldown');
                }
                else if (alarmState === 0){
                  setStatus(deviceName ? 'nasłuchiwanie' : 'nieaktywny');
                }
              }
            })
            
          } catch (error) {
            Alert.alert('Błąd Bluetooth', 'Błąd odbierania danych o alarmie');
          }

          try {
            device.monitorCharacteristicForService(BATTERY_SERVICE_UUID, BATTERY_CHARACTERISTIC_UUID, async (error, characteristic) =>{
              if(characteristic?.value){
                const batteryLevel = decode(characteristic.value).charCodeAt(0);
                setBattery(batteryLevel);
                await AsyncStorage.setItem('@sguard_last_battery', batteryLevel.toString());
                getCurrentTimestamp();
              }
            })

            const batteryData = await device.readCharacteristicForService(BATTERY_SERVICE_UUID, BATTERY_CHARACTERISTIC_UUID);
            if (batteryData?.value) {
              const initialBattery = decode(batteryData.value).charCodeAt(0);
              setBattery(initialBattery);
              await AsyncStorage.setItem('@sguard_last_battery', initialBattery.toString());
              getCurrentTimestamp();
            }

          } catch (error) {
            Alert.alert('Błąd Bluetooth', 'Błąd odbierania danych o stanie baterii');
          }

          device.onDisconnected((error, device) => {
            activeBLEDevice = null;
            setConnectedDevice(null);
            setDeviceName(null);
            setStatus('nieaktywny');
            
            if (!manualDisconnect.current) {
              setTimeout(() => {
                scanAndConnect();
              }, 3000);
            }
          });
    }
    else {
    BLEManager.startDeviceScan(null, null, async (error, device) => {
      if (error) {
        BLEManager.stopDeviceScan();
        return;
      }
      if (device?.name != null && device.name.startsWith('SGuard')){
        BLEManager.stopDeviceScan();
        try {
          const connected = await device.connect();
          await connected.discoverAllServicesAndCharacteristics();
          activeBLEDevice = connected;
          setConnectedDevice(connected);
          setDeviceName(device.name || 'SGuard P-1');
          setStatus('nasłuchiwanie');
          try {
            connected.monitorCharacteristicForService(ALARM_SERVICE_UUID, ALARM_CHARACTERISTIC_UUID, (error, characteristic) =>{
              if(characteristic?.value){
                const alarmState = decode(characteristic.value).charCodeAt(0);

                if (alarmState === 1){
                  triggerAlarm();
                }
                else if (alarmState === 2){
                  setStatus('cooldown');
                }
                else if (alarmState === 0){
                  setStatus(deviceName ? 'nasłuchiwanie' : 'nieaktywny');
                }
              }
            })
          } catch (error) {
            Alert.alert('Błąd Bluetooth', 'Błąd odbierania danych o alarmie');
          }

          try {
            connected.monitorCharacteristicForService(BATTERY_SERVICE_UUID, BATTERY_CHARACTERISTIC_UUID, async (error, characteristic) =>{
              if(characteristic?.value){
                const batteryLevel = decode(characteristic.value).charCodeAt(0);
                await AsyncStorage.setItem('@sguard_last_battery', batteryLevel.toString());
                setBattery(batteryLevel);
                getCurrentTimestamp();
              }
            })

            const batteryData = await device.readCharacteristicForService(BATTERY_SERVICE_UUID, BATTERY_CHARACTERISTIC_UUID);
            if (batteryData?.value) {
              const initialBattery = decode(batteryData.value).charCodeAt(0);
              setBattery(initialBattery);
              await AsyncStorage.setItem('@sguard_last_battery', initialBattery.toString());
              getCurrentTimestamp();
            }

          } catch (error) {
            Alert.alert('Błąd Bluetooth', 'Błąd odbierania danych o stanie baterii');
          }

          device.onDisconnected((error, device) => {
            activeBLEDevice = null;
            setConnectedDevice(null);
            setDeviceName(null);
            setStatus('nieaktywny');
            
            if (!manualDisconnect.current) {
              setTimeout(() => {
                scanAndConnect();
              }, 3000);
            }
          });
        }
        catch (error){
          Alert.alert('Błąd Bluetooth', 'Nie można nawiązać połączenia z urządzeniem');
        }
      }
    });
    setTimeout(() => {
      BLEManager.stopDeviceScan();
    }, 10000);
  }
  };

  const [currentScreen, setCurrentScreen] = useState<'home' | 'history'>('home');

  const [battery, setBattery] = useState(0);

  const statusColors = {
    nasłuchiwanie : '#06c110',
    alarm: '#EF4444',
    cooldown: '#EA580C',
    nieaktywny: '#64748B'
  };
  const statusLabels = {
    nasłuchiwanie: 'Nasłuchiwanie',
    alarm: 'ALARM',
    cooldown: 'ALARM',
    nieaktywny: 'Nieaktywny',
  };

  const toggleDeviceConnection = async () => {
    if (deviceName){
      await AsyncStorage.setItem('@alarm_cancelled', 'true');
      manualDisconnect.current = true;
      await connectedDevice?.cancelConnection();
      setConnectedDevice(null);
      activeBLEDevice = null;
      setDeviceName(null);
      setStatus('nieaktywny');
    }
    else{
      manualDisconnect.current = false;
      scanAndConnect();
    }
  }

  const [alarms, setAlarms] = useState<AlarmItem[]>([]);

  const totalAlarms = alarms.length;
  const activeAlarms = alarms.filter((alarm) => alarm.status === 'Aktywowany').length;
  const cancelledAlarms = alarms.filter((alarm) => alarm.status === 'Anulowany').length;

  {/*Anulowanie i nie anulowanie alarmu */}
  const recordAlarm = (alarmStatus: 'Anulowany' | 'Aktywowany') => {

    const succeedLocalization = (position: any) =>{
      const new_alarm: AlarmItem = {id: Date.now().toString(), date: new Date().toLocaleDateString('pl-PL'), time: new Date().toLocaleTimeString('pl-PL'), 
      status: alarmStatus, latitude: position.coords.latitude, longitude: position.coords.longitude};
      const updatedAlarms = [new_alarm, ...alarms];
      setAlarms(updatedAlarms);
      saveAlarmsToStorage(updatedAlarms);
      if (alarmStatus === 'Aktywowany' && emergencyContact.number.trim().length > 0) {

        const fullNumber = `${emergencyContact.prefix.trim()}${emergencyContact.number.replace(/\D/g, '')}`;
        const message = `SGuard ALARM! Moja pozycja:\nhttps://maps.google.com/?q=${position.coords.latitude},${position.coords.longitude}`;
        SendDirectSms(fullNumber, message)
        .catch((err: any) => Alert.alert('Błąd wysyłania SMS', 'Nie udało się wysłać wiadomości alarmowej. Sprawdź zasięg sieci komórkowej lub środki na koncie.'));
      }
    }
    const failedLocalization = (error: any) =>{
      const new_alarm: AlarmItem = {id: Date.now().toString(), date: new Date().toLocaleDateString('pl-PL'), time: new Date().toLocaleTimeString('pl-PL'), 
      status: alarmStatus, latitude: 0, longitude: 0};
      const updatedAlarms = [new_alarm, ...alarms];
      setAlarms(updatedAlarms);
      saveAlarmsToStorage(updatedAlarms);
      if (alarmStatus === 'Aktywowany' && emergencyContact.number.trim().length > 0) {

        const fullNumber = `${emergencyContact.prefix.trim()}${emergencyContact.number.replace(/\D/g, '')}`;
        const message = `SGuard ALARM! Wykryto zagrozenie, brak ustalonej pozycji GPS.`;
        SendDirectSms(fullNumber, message)
        .catch((err: any) => Alert.alert('Błąd wysyłania SMS', 'Nie udało się wysłać wiadomości alarmowej. Sprawdź zasięg sieci komórkowej lub środki na koncie.'));
      }
      Alert.alert('Błąd lokalizacji', 'Nie udało się ustalić lokalizacji', [{
        text: 'Rozumiem',
        style: 'default'
      }])
    }

    Geolocation.getCurrentPosition(succeedLocalization, failedLocalization, {enableHighAccuracy: false, timeout: 20000, maximumAge: 5000});
    setStatus(activeBLEDevice ? 'nasłuchiwanie' : 'nieaktywny');
  }

  const handleAlarmCancellation = async () => {
    await AsyncStorage.setItem('@alarm_cancelled', 'true');
    Vibration.cancel();

    await notifee.displayNotification({
      id: 'sguard_service',
      title: '🛡️ SGuard P-1',
      body: 'Ochrona aktywna - aplikacja czuwa w tle',
      android: {
        channelId: 'sguard_monitoring',
        asForegroundService: true,
        ongoing: true,
        pressAction: { id: 'default' },
      },
    });

    if (activeBLEDevice) {
      try {
        const zeroBase64 = encode(String.fromCharCode(0));
        await activeBLEDevice.writeCharacteristicWithoutResponseForService(
          ALARM_SERVICE_UUID,
          ALARM_CHARACTERISTIC_UUID,
          zeroBase64
        );
      } catch (e) {}
    }

    recordAlarm('Anulowany');
  };

  const [rssi, setRssi] = useState(-100);

  const [batteryLastUpdate, setBatteryLastUpdate] = useState('Brak danych');

  const getCurrentTimestamp = async () =>{
    const now = `${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString()}`;
    setBatteryLastUpdate(now);
    await AsyncStorage.setItem('@sguard_last_sync', now);
  }

  {/*Zapisywanie danych do pamięci */}
  const saveAlarmsToStorage = async (dataToSave: AlarmItem[]) =>{
    try {
      await AsyncStorage.setItem('@sguard_alarms', JSON.stringify(dataToSave));
    } catch (error) {
      Alert.alert('Error','Nie udało się zapisać danych');
    }
  }

  const saveEmergencyContactToStorage = async (prefix: string, number: string) => {
    try {
      const contactData = {
        prefix: prefix.trim(),
        number: number.trim(),
      };

      await AsyncStorage.setItem('@sguard_contact', JSON.stringify(contactData));
    } catch (error) {
      Alert.alert('Error', 'Nie udało się zapisać danych');
    }
  };

  const validateNumberEntered = (prefix: string, number: string)=>{
    const strippedNumber = number.replace(/\D/g, '');
    if (!prefix.trim() || strippedNumber.length < 9){
      Alert.alert('Niepoprawny numer', 'Numer musi składać się z co najmniej 9 cyfr.');
      return;
    }
    else{
      setEnteredNumber(number);
      setEnteredPrefix(prefix);
      setEmergencyContact({prefix, number});
      saveEmergencyContactToStorage(prefix, number);
      setSettingsOpened(false);
    }
  };

  const triggerAlarm = async () => {
    const endTime = Date.now() + 10000;
    await AsyncStorage.setItem('@alarm_end_time', endTime.toString());
    await AsyncStorage.setItem('@alarm_cancelled', 'false');
    setStatus('alarm');

    Vibration.vibrate([600, 400], true);

    await notifee.displayNotification({
      id: 'sguard_service',
      title: '⚠️ WYKRYTO ZAGROŻENIE!',
      body: 'Pozostało 10s do wysłania SOS! Dotknij, aby anulować.',
      android: {
        channelId: 'sguard_emergency',
        importance: AndroidImportance.HIGH,
        ongoing: true,
        pressAction: { id: 'default' },
        actions: [
          {
            title: '🛑 ANULUJ ALARM',
            pressAction: { id: 'cancel_alarm' },
          },
        ],
      },
    });

    if (alarmTimeoutRef.current) {
      clearTimeout(alarmTimeoutRef.current);
    }

    alarmTimeoutRef.current = setTimeout(async () => {
      const isCancelled = await AsyncStorage.getItem('@alarm_cancelled');
      
      if (isCancelled === 'true') {
        return;
      }

      Vibration.cancel();
      await dispatchBackgroundEmergencySms();

      await notifee.displayNotification({id: 'sguard_service', title: `🛡️ SGuard`, body: 'Ochrona aktywna - aplikacja czuwa w tle', 
                                        android: {channelId: 'sguard_monitoring', asForegroundService: true, ongoing: true, pressAction: {id: 'default'}, actions: [],
                                        smallIcon: 'ic_launcher', color: '#FFB800'}});

      const savedData = await AsyncStorage.getItem('@sguard_alarms');
      if (savedData != null) {
        setAlarms(JSON.parse(savedData));
      }
      setStatus('cooldown');
      
      alarmTimeoutRef.current = null;
    }, 10000);
  };

  const [emergencyContact, setEmergencyContact] = useState({ prefix: '+48', number: '' });
  const [enteredNumber, setEnteredNumber] = useState('');
  const [enteredPrefix, setEnteredPrefix] = useState('+48');

  const [settingsOpened, setSettingsOpened] = useState(false);

  useEffect(() => {
  const subscription = BLEManager.onStateChange((state) => {
    
    if (state === 'PoweredOff') {
      BLEManager.stopDeviceScan();

      activeBLEDevice = null;
      setConnectedDevice(null);
      setDeviceName(null);
      setStatus('nieaktywny');

      Alert.alert(
        'Bluetooth wyłączony', 
        'Moduł Bluetooth w telefonie został wyłączony. Włącz go, aby korzystać z ochrony SGuard.'
      );
    }

  }, true);

  return () => subscription.remove();
  }, []);

  {/*Odpytywanie o RSSI */}
  useEffect(()=> {
  let timer: any;

    const askForRSSI = async () => {
      try{
      const deviceRSSI = await activeBLEDevice?.readRSSI();
      if (deviceRSSI?.rssi != null){
        setRssi(deviceRSSI.rssi);
      }
      }
      catch (error){
      }
    };

    askForRSSI();

    if (activeBLEDevice != null){
      timer = setInterval(askForRSSI, 5000);
    }

    return () =>{
      if (timer) clearInterval(timer);
    }
  }, [connectedDevice]
  )

  {/*Odliczanie na ekranie */}
  const [countdown, SetCountdown] = useState(10);

  useEffect(()=>{
    let timer: any

    if(status === 'alarm'){
      Vibration.vibrate([600,400], true);

      const syncTimer = async ()=>{
        const endTimeStr = await AsyncStorage.getItem('@alarm_end_time');
        if (!endTimeStr) return;

        const remainingMs = parseInt(endTimeStr, 10) - Date.now();
        const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));

        SetCountdown(remainingSec);
        
        if (remainingSec <= 0) {
          clearInterval(timer);
          setStatus('nasłuchiwanie');
          await AsyncStorage.removeItem('@alarm_end_time');
          setTimeout(async () => {
            const savedData = await AsyncStorage.getItem('@sguard_alarms');
            if (savedData != null) {
              setAlarms(JSON.parse(savedData));
            }
          }, 2500);
        }
      }

      syncTimer();
      timer = setInterval(syncTimer, 500);
    }

    return () =>{
      if (timer) clearInterval(timer);
      Vibration.cancel();
    }
  }, [status]);

  {/*Wyciąganie zapisanych danych z pamięci telefonu */}
  useEffect(() =>{
    let savedData: any;
    let savedEmergencyContact: any;
    let lastsync: any;
    let savedBattery: any
    const loadAlarmsFromStorage = async () =>{
      try {
        savedData = await AsyncStorage.getItem('@sguard_alarms');
        savedEmergencyContact = await AsyncStorage.getItem('@sguard_contact');
        lastsync = await AsyncStorage.getItem('@sguard_last_sync')
        savedBattery = await AsyncStorage.getItem('@sguard_last_battery');
        if (savedData != null) {
          setAlarms(JSON.parse(savedData));
        }
        if (savedEmergencyContact != null) {
          const parsedContact = JSON.parse(savedEmergencyContact);

          setEnteredPrefix(parsedContact.prefix);
          setEnteredNumber(parsedContact.number);
          
          setEmergencyContact(parsedContact);
        }
        if (lastsync != null){
          setBatteryLastUpdate(lastsync)
        }
        if (savedBattery != null) {
          setBattery(parseInt(savedBattery, 10));
        }
      } catch (error) {
        Alert.alert('Error', 'Nie udało się załadować danych.');
      }
    }
    loadAlarmsFromStorage();
  }, []);

  {/*Foreground Services funkcje pomocnicze */}
  useEffect(()=>{
    const setupNotificationChannels = async () =>{
      await notifee.requestPermission();
      await notifee.createChannel({id: 'sguard_monitoring', name: 'Czuwanie w tle', importance: AndroidImportance.LOW});
      await notifee.createChannel({id: 'sguard_emergency', name: 'Alarmy SOS', importance: AndroidImportance.HIGH});
    }
    setupNotificationChannels();
    }, []
  );

  useEffect(()=>{
    const stopForegroundService = async () =>{
      await notifee.stopForegroundService();
    }
    const startForegroundService = async () =>{
      await notifee.displayNotification({id: 'sguard_service', title: `🛡️ SGuard`, body: 'Ochrona aktywna - aplikacja czuwa w tle', 
                                        android: {channelId: 'sguard_monitoring', asForegroundService: true, ongoing: true, pressAction: {id: 'default'}, actions: [],
                                        smallIcon: 'ic_launcher', color: '#FFB800'}});

    }
    const startHighImportanceForegroundService = async () =>{
      await notifee.displayNotification({id: 'sguard_service', title: `⚠️ WYKRYTO ZAGROŻENIE!`, body: 'Alarm SGuard jest aktywny! Kliknij, aby anulować.', 
                                        android: {channelId: 'sguard_emergency', asForegroundService: true, ongoing: true, pressAction: {id: 'default'}, actions:
                                      [{title: '🛑 ANULUJ ALARM', pressAction: {id: 'cancel_alarm'}}]}});
    }
    if (deviceName === null){
      stopForegroundService();
    }
    else if (deviceName?.startsWith('SGuard') && status === 'nasłuchiwanie'){
      startForegroundService();
    }
    else if (deviceName?.startsWith('SGuard') && status === 'alarm'){
      startHighImportanceForegroundService();
    }
  }, [deviceName, status]
  );

  useEffect(() => {
  const unsubscribe = notifee.onForegroundEvent(({ type, detail }) => {
    if (type === EventType.ACTION_PRESS && detail.pressAction?.id === 'cancel_alarm') {
      handleAlarmCancellation();
    }
  });

  return () => unsubscribe();
}, [alarms, deviceName]);

  {/*Obsługa powrotu do aplikacji */}
  useEffect(() => {
    const subscription = AppState.addEventListener('change', async (nextAppState) => {
      if (nextAppState === 'active') {
        const savedData = await AsyncStorage.getItem('@sguard_alarms');

        if (savedData != null) {
          setAlarms(JSON.parse(savedData));
        }

        const wasCancelled = await AsyncStorage.getItem('@alarm_cancelled');

        if (wasCancelled === 'true') {
          const savedData = await AsyncStorage.getItem('@sguard_alarms');
          if (savedData != null) {
            setAlarms(JSON.parse(savedData));
          }
          setStatus(deviceName ? 'nasłuchiwanie' : 'nieaktywny');
          return;
        } 

        const endTimeStr = await AsyncStorage.getItem('@alarm_end_time');
        if (endTimeStr) {
          await AsyncStorage.removeItem('@alarm_end_time');
          const remainingMs = parseInt(endTimeStr, 10) - Date.now();
          if (remainingMs <= 0){
            const savedData = await AsyncStorage.getItem('@sguard_alarms');
            if (savedData != null) {
              setAlarms(JSON.parse(savedData));
            }
            setStatus(deviceName ? 'nasłuchiwanie' : 'nieaktywny');
            return;
          }  
        }
      }
    })

    return () => subscription.remove();
  }, [alarms, deviceName]);

  {/*Odpytywanie o uprawnienia */}
  useEffect(() =>{
    const askForPermissions = async () =>{
      const permissionLocalizationGranted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);

      if (permissionLocalizationGranted != PermissionsAndroid.RESULTS.GRANTED){
        Alert.alert(
          'Wymagane uprawnienie', 
          'Aplikacja SGuard wymaga stałego dostępu do lokalizacji, aby w razie zagrożenia przesłać Twoje współrzędne. Bez tego ochrona nie może działać.',
          [{
            text: 'Rozumiem',
            style: 'default',
            onPress: () =>{
              BackHandler.exitApp();
            },
            
          }],
          { cancelable: false }
        )
        return;
      }

      const permissionSMSGranted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.SEND_SMS);

      if (permissionSMSGranted != PermissionsAndroid.RESULTS.GRANTED){
        Alert.alert(
          'Wymagane uprawnienie', 
          'Aplikacja SGuard wymaga możliwości wysyłania SMS, aby w razie zagrożenia przesłać Twoje współrzędne. Bez tego ochrona nie może działać.',
          [{
            text: 'Rozumiem',
            style: 'default',
            onPress: () =>{
              BackHandler.exitApp();
            },
            
          }],
          { cancelable: false }
        )
      }

      if (Platform.OS === 'android' && Platform.Version >= 31) {
  

      const permissionBluetoothScanGranted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN);

      if (permissionBluetoothScanGranted != PermissionsAndroid.RESULTS.GRANTED){
        Alert.alert(
          'Wymagane uprawnienie', 
          'Aplikacja SGuard wymaga możliwości wyszukiwania urządzeń poprzez Bluetooth. Bez tego ochrona nie może działać.',
          [{
            text: 'Rozumiem',
            style: 'default',
            onPress: () =>{
              BackHandler.exitApp();
            },
            
          }],
          { cancelable: false }
        )
      }

      const permissionBluetoothConnectGranted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT);

      if (permissionBluetoothConnectGranted != PermissionsAndroid.RESULTS.GRANTED){
        Alert.alert(
          'Wymagane uprawnienie', 
          'Aplikacja SGuard wymaga możliwości łączenia się z urządzeniami poprzez Bluetooth. Bez tego ochrona nie może działać.',
          [{
            text: 'Rozumiem',
            style: 'default',
            onPress: () =>{
              BackHandler.exitApp();
            },
            
          }],
          { cancelable: false }
        )
      }

    }
  }
    askForPermissions();
  }, []);

  const displayStatus: StatusType = (status === 'alarm' || status === 'cooldown')
    ? status 
    : (deviceName ? 'nasłuchiwanie' : 'nieaktywny');

  {/* Obsluga dwóch ekranów */}
  if (currentScreen === 'history') {
    return (
      <HistoryScreen 
        onBack={() => setCurrentScreen('home')}
        alarmsList = {alarms}
        onClearAlarms={() => {setAlarms([]); saveAlarmsToStorage([])}}
      />
    );
  }

  return (
    
    <View style = {styles.rootContainer}>
      <StatusBar barStyle="light-content"/>

      <Image
        source={require('./assets/background.png')} 
        style={[StyleSheet.absoluteFill, {width: '100%', height: '100%', opacity: 0.95}]}
        resizeMode="cover"
      />

      <SafeAreaView style = {styles.main_container}>

        {/* Obsługa popupa z alarmem  */}
        <Modal visible = {status === 'alarm'} transparent animationType='fade'>

          <View style = {styles.popup_container}>
            <View style = {styles.popup_main}>
              <View style = {{width: 80, height: 80, borderRadius: 40, backgroundColor: 'rgba(239, 68, 68, 0.12)', 
                borderWidth: 1, borderColor: 'rgba(239, 68, 68, 0.4)'}}>
                  <Text style = {{fontSize: 50, textAlign: 'center', marginTop: -2}}>
                    ⚠️
                  </Text>
              </View>      
              <Text style = {{fontSize: 18, fontWeight: 'bold', textAlign: 'center', color: '#e2e9e2', letterSpacing: 1.5}}>
                STAN ALARMOWY
              </Text>
              
              <Text style = {{fontSize: 14, color: '#e2e9e2', textAlign: 'center'}}>
                Urządzenie wykryło słowo kluczowe. Zaraz włączy się alarm.
              </Text>
              <Text style = {{fontSize: 54, fontWeight: 'bold', textAlign: 'center', color: '#EF4444'}}>
                {countdown}
              </Text>
              <TouchableOpacity style = {{backgroundColor: '#EF4444', borderRadius: 12, paddingVertical: 16, paddingHorizontal: 8, width: '100%'}}
                                onPress={handleAlarmCancellation}>
                <Text style = {{fontSize: 16, fontWeight: 'bold', textAlign: 'center', color: '#e2e9e2'}}>
                  ANULUJ
                </Text>
              </TouchableOpacity>
            </View>
          </View>

        </Modal>

        {/*Popup z zapisywaniem numeru telefonu */}
        <Modal visible = {settingsOpened === true} transparent animationType='fade'>
          <View style = {styles.popup_container}>
            <View style = {styles.popup_contact}>
                <View style = {{width: 80, height: 80, borderRadius: 40, backgroundColor: 'rgba(239, 68, 68, 0.12)', 
                borderWidth: 1, borderColor: 'rgba(239, 68, 68, 0.4)', justifyContent: 'center', alignItems: 'center'}}>
                  <Text style = {{fontSize: 32, textAlign: 'center', marginTop: -2}}>
                    📞
                  </Text>
                </View> 
                <Text style = {{fontSize: 18, fontWeight: 'bold', textAlign: 'center', color: '#e2e9e2', letterSpacing: 1}}>
                  KONTAKT ALARMOWY
                </Text>
                <Text style = {{fontSize: 14, color: '#e2e9e2', textAlign: 'center'}}>
                  Na ten numer zostanie wysłana wiadomość SMS z Twoją lokalizacją GPS w razie aktywacji alarmu.
                </Text>
                <View style = {{flexDirection: 'row', gap: 8, width: '100%'}}>
                  <TextInput style = {{backgroundColor: 'rgba(255, 255, 255, 0.05)', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.15)', width: 75,
                                        borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, color: '#FFFFFF', fontSize: 16, fontWeight: 'bold', textAlign: 'center'}}
                              placeholder='+48' placeholderTextColor="#64748B" keyboardType="phone-pad" maxLength={4}
                              value={enteredPrefix} onChangeText={(text) => setEnteredPrefix(text)}
                              >
                  </TextInput>

                  <TextInput style = {{backgroundColor: 'rgba(255, 255, 255, 0.05)', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.15)', flex: 1,
                                        borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, color: '#FFFFFF', fontSize: 16, fontWeight: 'bold'}}
                              placeholder='123 456 789' placeholderTextColor="#64748B" keyboardType="phone-pad" maxLength={11}
                              value={enteredNumber} onChangeText={(text) => setEnteredNumber(text)}
                              >
                  </TextInput>
                </View>
                <View style = {{flexDirection: 'row', gap: 12, width: '100%', marginTop: 6}}>
                  <TouchableOpacity style = {{backgroundColor: 'rgba(255, 255, 255, 0.06)', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.12)',
                                              borderRadius: 10, paddingVertical: 12, alignItems: 'center', flex: 1}}
                                    onPress={() => {
                                      setEnteredPrefix(emergencyContact.prefix);
                                      setEnteredNumber(emergencyContact.number);
                                      setSettingsOpened(false);
                                    }}
                  >
                    <Text style = {{color: '#94A3B8', fontSize: 14, fontWeight: '600'}}>
                      ANULUJ
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity style = {{backgroundColor: '#FFB800', borderRadius: 10, paddingVertical: 12, alignItems: 'center', flex: 1}}
                                    onPress={() => validateNumberEntered(enteredPrefix, enteredNumber)}>
                    <Text style = {{color: '#0F172A', fontSize: 14, fontWeight: 'bold'}}>
                      ZAPISZ
                    </Text>
                  </TouchableOpacity>
                </View>
            </View>
          </View>
        </Modal>
      
        {/* teskt na samej górze */}
        <View style = {{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'}}>
          <Text style = {{color: '#94A3B8', fontSize: 17, fontWeight: '600', textAlign: 'center', flex: 10}}>
            POŁĄCZONE URZĄDZENIE
          </Text>
          <TouchableOpacity style = {{flex: 1}} onPress={()=>setSettingsOpened(true)}>
            <Text style = {{fontSize: 30}}>
                ⚙️
            </Text>
          </TouchableOpacity>
        </View>

        <View style = {styles.status_container}>
        
          <View style = {styles.status_row}>
            
            {/* kolumna z nazwą połączonego urządzenia */}
            <View style = {styles.status_column}>
              <Text style = {{ color: '#94A3B8', fontSize: 15, textAlign: 'center', marginBottom: 8}}>
                Urządzenie
              </Text>
              
              <View style = {{flexDirection: 'row', alignItems: 'center', gap: 6}}>
                <TouchableOpacity style = {{width: 90, height: 20, borderRadius: 4, backgroundColor: deviceName ? '#06c110' : '#64748B'}}
                                  onPress={toggleDeviceConnection}>
                  <Text style = {{fontWeight: 'bold', color: '#e2e9e2', fontSize: 13, textAlign: 'center'}}>
                    {deviceName ? deviceName : 'Brak'}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style = {{marginTop: 10, alignItems: 'center'}}>
              </View>
            </View>
            
            {/* odstęp między kolumnami */}
            <View style = {styles.status_empty_column}>
            
            </View>
            
            {/* kolumna ze statusem urządzenia */}
            <View style = {styles.status_column}>
              <Text style = {{color: '#94A3B8', fontSize: 15, textAlign: 'center', marginBottom: 5, marginTop: 3}}>
                Status
              </Text>
              <View style = {{borderRadius: 20, paddingVertical: 4, paddingHorizontal: 8, backgroundColor: statusColors[displayStatus]}}>
                <Text style = {{color: '#e2e9e2', fontSize: 13, textAlign: 'center'}}>
                  {statusLabels[displayStatus]}
                </Text>
              </View>
              <View style = {{marginTop: 10, alignItems: 'center'}}>
              </View>
            </View>
            
            {/* pusta kolumna */}
            <View style = {styles.status_empty_column}>
            
            </View>
            
            {/* kolumna ze statusem baterii */}
            <View style = {styles.status_column}>
              <Text style = {{color: '#94A3B8', fontSize: 15, textAlign: 'center', marginBottom: 5}}>
                Bateria
              </Text>
              
              <View style = {{width: 60, height: 20, borderRadius: 3, alignItems: 'center', backgroundColor: '#000000', overflow: 'hidden'}}>
                <View style = {{
                  width: displayStatus === 'nieaktywny' ? '100%' : `${Math.max(battery, 8)}%`, 
                  height: 20, 
                  borderRadius: 3, 
                  backgroundColor: displayStatus === 'nieaktywny' ? '#64748B' :
                                   battery > 40 ? '#06c110' :
                                   battery > 20 ? '#FFB800' :
                                   '#EF4444', 
                  alignSelf: 'flex-start'
                }}>
                </View>
                
                <Text style = {{color: '#e2e9e2', fontSize: 13, fontWeight: 'bold', textAlign: 'center', position: 'absolute', top: 0, bottom: 0, left: 0, right: 0}}>
                    {displayStatus === 'nieaktywny' ? 'Brak' : `${battery}%`}
                </Text>
              </View>
              
              <View style = {{marginTop: 10, alignItems: 'center'}}>
                <Text style = {{fontSize: 8, textAlign: 'center', color: '#97a598'}}>
                  {displayStatus === 'nieaktywny' 
                    ? 'Brak połączenia' 
                    : `Ostatnia synchronizacja:\n ${batteryLastUpdate}`}
                </Text>
              </View>
            </View>
          
          </View>
          
        </View>
        
        {/* TEkst między panelami */}
        <Text style = {{color: '#94A3B8', fontSize: 17, fontWeight: '600', textAlign: 'center', marginTop: 60}}>
        INFORMACJE DODATKOWE
      </Text>

        {/* karta statystyk i siły sygnału */}
        <View style = {styles.signalstats_container}>

          {/* statystyki urządzenia  */}
          <View style = {styles.stats_container}>
            <Text style = {{fontSize: 15, fontWeight: '600', color: '#94A3B8', marginBottom: 0, marginTop: 0, textAlign: 'center'}}>
              STATYSTYKI
            </Text>

            <View style = {styles.stats_row}>

              {/* pusta kolumna */}
              <View style = {styles.stats_empty_column}>
              </View>

              {/* kolumna wszystkie alarmy */}
              <View style = {styles.stats_column}>

                <Text style = {{fontSize: 24, fontWeight: 'bold', textAlign: 'center', color: '#FFB800'}}>
                  {totalAlarms}
                </Text>
                <Text style = {{fontSize: 12, color: '#94A3B8', textAlign: 'center', fontWeight: 'bold'}}>
                  Łącznie
                </Text>
              </View>

              {/* pusta kolumna */}
              <View style = {styles.stats_empty_column}>
              </View>

              {/* kolumna z aktywowanymi alarmami */}
              <View style = {styles.stats_column}>
                <Text style = {{fontSize: 24, fontWeight: 'bold', textAlign: 'center', color: '#EF4444'}}>
                  {activeAlarms}
                </Text>
                <Text style = {{fontSize: 12, color: '#94A3B8', textAlign: 'center', fontWeight: 'bold'}}>
                  Aktywowane
                </Text>
              </View>

              {/* pusta kolumna */}
              <View style = {styles.stats_empty_column}>
              </View>

              {/* kolumna z anulowanymi alarmami */}
              <View style = {styles.stats_column}>
                <Text style = {{fontSize: 24, fontWeight: 'bold', textAlign: 'center', color: '#10B981'}}>
                  {cancelledAlarms}
                </Text>
                <Text style = {{fontSize: 12, color: '#94A3B8', textAlign: 'center', fontWeight: 'bold'}}>
                  Anulowane
                </Text>
              </View>

              {/* pusta kolumna */}
              <View style = {styles.stats_empty_column}>
              </View>

            </View>
          </View>

          {/* sygnał z urządzenia */}
          <View style = {styles.signal_container}>
            <Text style = {{fontSize: 15, fontWeight: '600', color: '#94A3B8', marginBottom: 20, marginTop: 0, textAlign: 'center'}}>
            ZASIĘG
          </Text>
            <View style = {{flexDirection: 'row', gap: 3, alignItems: 'flex-end', justifyContent: 'center'}}>
              <View style = {{width: 4, borderRadius: 2, height: 6, backgroundColor: rssi > - 100 ? '#FFB800' : 'rgba(255, 255, 255, 0.15)'}}>
              </View>
              <View style = {{width: 4, borderRadius: 2, height: 10, backgroundColor: rssi > -85 ? '#FFB800' : 'rgba(255, 255, 255, 0.15)'}}>
              </View>
              <View style = {{width: 4, borderRadius: 2, height: 14, backgroundColor: rssi > -70 ? '#FFB800' : 'rgba(255, 255, 255, 0.15)'}}>
              </View>
              <View style = {{width: 4, borderRadius: 2, height: 18, backgroundColor: rssi > -55 ? '#FFB800' : 'rgba(255, 255, 255, 0.15)'}}>
              </View>
            </View>
            <Text style = {{fontSize: 12, color: '#94A3B8', textAlign: 'center', fontWeight: 'bold', marginTop: 8}}>
              {rssi} dBm
            </Text>
          </View>

        </View>
      
      {/* napis ostatnie alarmy */}
      <Text style = {{color: '#94A3B8', fontSize: 17, fontWeight: '600', marginBottom: 8, textAlign: 'center', marginTop: 60}}>
        OSTATNIE ALARMY
      </Text>

      {/* sekcja z alarmami */}
      <View style = {styles.alarms_container}>
        {
          alarms.slice(0,3).map((item) => (

            <View key = {item.id} style = {styles.alarms_row}>
              
              <View style = {{height: 30, backgroundColor: 'rgba(255, 255, 255, 0.06)', width: 1}}>
              </View>

              <View style = {{flex: 2}}>
                <Text style = {{color: '#94A3B8', fontSize: 12, fontWeight: 'bold', textAlign: 'center'}}>
                  {item.date}
                </Text>
                <Text style = {{color: '#94A3B8', fontSize: 12, fontWeight: 'bold', textAlign: 'center'}}>
                  {item.time}
                </Text>
              </View>

              <View style = {{height: 30, backgroundColor: 'rgba(255, 255, 255, 0.06)', width: 1}}>
              </View>

              <Text style = {{fontSize: 12, fontWeight: 'bold', color: item.status === 'Aktywowany' ? '#EF4444' : '#10B981', flex: 3, textAlign: 'center'}}>
                {item.status}
              </Text>

              <View style = {{height: 30, backgroundColor: 'rgba(255, 255, 255, 0.06)', width: 1}}>
              </View>

              <TouchableOpacity style = {{borderRadius: 8, paddingVertical: 6, paddingHorizontal: 10, flex: 4}}
                                onPress={() => openMapsLocation(item.latitude, item.longitude)}>
                <Text style = {{fontSize: 12, fontWeight: 'bold', color: '#94A3B8', textAlign: 'center'}}>
                  📍 {item.latitude.toFixed(4)}, {item.longitude.toFixed(4)}
                </Text>
              </TouchableOpacity>

              <View style = {{height: 30, backgroundColor: 'rgba(255, 255, 255, 0.06)', width: 1}}>
              </View>

            </View>

          ))
        }
        
        {/* Przycisk przenoszący na drugi ekran */}
        <TouchableOpacity style = {{alignSelf: 'flex-end', marginVertical: 8}}
                          onPress={() => setCurrentScreen('history')}>
              <View style = {{paddingVertical: 7, borderRadius: 10, borderWidth: 0, backgroundColor: 'rgba(18, 24, 32, 0.8)', paddingHorizontal: 12}}>
                <Text style = {{color: '#FFB800', fontSize: 12, fontWeight: '600', }}>
              Zobacz pełną historię
            </Text>
          </View>
        </TouchableOpacity>   

      </View>
      
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({

  rootContainer: {
    flex: 1,
  },

  main_container: {
    flex: 1,
    backgroundColor: 'transparent',
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 16,
  },
  
  status_container: {
    backgroundColor: 'rgba(18, 24, 32, 0.8)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    padding: 12,
  },
  
  status_row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  
  status_column: {
    alignItems: 'center',
    flex: 1,
  },
  
  status_empty_column: {
    width: 0,
    height: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  
  signalstats_container: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'stretch',
  },

  stats_container: {
    backgroundColor: 'rgba(18, 24, 32, 0.8)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    padding: 0,
    flex: 3,
  },

  signal_container: {
    flex: 1,
    backgroundColor: 'rgba(18, 24, 32, 0.8)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    padding: 0,
  },
  
  stats_empty_column: {
    width: 0,
    height: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  
  stats_column: {
    alignItems: 'center',
    flex: 1,
    paddingVertical: 14,
  },
  
  stats_row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  
  alarms_container: {
    backgroundColor: 'rgba(18, 24, 32, 0.8)', 
    borderRadius: 16, 
    borderColor: 'rgba(255, 255, 255, 0.08)', 
    paddingHorizontal: 16,
  },
  
  alarms_row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
  },

  popup_container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
  },

  popup_main: {
    width: '80%',
    gap: 16,
    backgroundColor: 'rgba(18, 24, 32, 0.8)',
    flexDirection: 'column',
    borderColor: 'rgba(186, 7, 7, 0.84)', 
    borderRadius: 16,
    borderWidth: 2,
    padding: 20,
    alignItems: 'center',
  },

  popup_contact: {
    width: '80%',
    gap: 16,
    backgroundColor: 'rgba(18, 24, 32, 0.8)',
    flexDirection: 'column',
    borderColor: 'rgba(255, 255, 255, 0.08)', 
    borderRadius: 16,
    borderWidth: 2,
    padding: 20,
    alignItems: 'center',
  },

});

export default App;