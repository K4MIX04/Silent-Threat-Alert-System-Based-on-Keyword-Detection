import {View, Text, StyleSheet, TouchableOpacity, FlatList, Image, BackHandler, Alert} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import React, {useEffect, useState} from 'react';
import { AlarmItem, openMapsLocation} from './App';


type HistoryProps = {
  onBack: () => void;
  alarmsList: AlarmItem[];
  onClearAlarms: () => void;
};

type FilterType = 'Wszystkie' | 'Aktywowany' | 'Anulowany';


function HistoryScreen({ onBack,  alarmsList, onClearAlarms}: HistoryProps ) {

  const [activeFilter, setActiveFilter] = useState<FilterType>('Wszystkie');

  const [filteredAlarms, setFilteredAlarms] = useState<AlarmItem[]>([]);
  
  const handleClearPress = () => {
    Alert.alert('Wyczyść historię', 'Czy na pewno chcesz usunąć wszystkie zarejestrowane alarmy i zresetować statystyki?', [
    {
        text: 'Anuluj',
        style: 'cancel',
    },
    {
        text: 'Usuń',
        style: 'destructive',
        onPress: () => {
            onClearAlarms()
        }
    },
    ]);
  }

  useEffect(() =>{
    if (activeFilter === 'Wszystkie'){
      setFilteredAlarms(alarmsList);
    }
    else if (activeFilter === 'Aktywowany'){
      setFilteredAlarms(alarmsList.filter((alarmsList) => alarmsList.status === 'Aktywowany'));
    }
    else{
      setFilteredAlarms(alarmsList.filter((alarmsList) => alarmsList.status === 'Anulowany'));
    }
  }, [activeFilter, alarmsList]
  );

  useEffect(() => {
    const handleBackPress = () => {
        onBack();
        return true;
    };

    const subscription = BackHandler.addEventListener(
        'hardwareBackPress',
        handleBackPress
    );

    return () => subscription.remove();
    }, [onBack]);

  return (
    <View style = {styles.rootContainer}>

      <Image
        source={require('./assets/background.png')} 
        style={[StyleSheet.absoluteFill, {width: '100%', height: '100%', opacity: 0.95}]}
        resizeMode="cover"
      />
        <SafeAreaView style = {styles.main_container}>

            {/* pasek nawigacji na górze */}
            <View style = {styles.upper_navigation_bar}>

            <TouchableOpacity style = {{}}
                                onPress={onBack}>
                <View style = {{paddingVertical: 7, borderRadius: 10, borderWidth: 1, backgroundColor: 'rgba(18, 24, 32, 0.8)', paddingHorizontal: 12}}>
                <Text style = {{color: '#FFB800', fontSize: 12, fontWeight: '600', }}>
                    ← Wróć
                </Text>
                </View>
            </TouchableOpacity>

            <View>

            </View>

            <Text style = {{color: '#94A3B8', fontSize: 17, fontWeight: '600', textAlign: 'center'}}>
                HISTORIA ALARMÓW
            </Text>

            <TouchableOpacity style = {{}}
                onPress={handleClearPress}>
                <View style = {{paddingVertical: 7, borderRadius: 10, borderWidth: 1, backgroundColor: 'rgba(18, 24, 32, 0.8)', paddingHorizontal: 12}}>
                <Text style = {{color: '#EF4444', fontSize: 12, fontWeight: '600', }}>
                    🗑️Wyczyść
                </Text>
                </View>
            </TouchableOpacity>

            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginVertical: 10, justifyContent: 'center'}}>
              <TouchableOpacity style = {{borderRadius: 20, paddingVertical: 6, paddingHorizontal: 14, borderWidth: 1, 
                                          backgroundColor: activeFilter === 'Wszystkie' ? 'rgba(255, 184, 0, 0.15)' : 'rgba(18, 24, 32, 0.7)', 
                                          borderColor: activeFilter === 'Wszystkie' ? '#FFB800' : 'rgba(255, 255, 255, 0.08)'}}
                                onPress={() => setActiveFilter('Wszystkie')}
                                >
                <Text style = {{color: activeFilter === 'Wszystkie' ? '#FFB800' : '#94A3B8', fontSize: 12, fontWeight: activeFilter === 'Wszystkie' ? 'bold' : '500'}}>
                  {`Wszystkie (${alarmsList.length})`}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style = {{borderRadius: 20, paddingVertical: 6, paddingHorizontal: 14, borderWidth: 1, 
                                          backgroundColor: activeFilter === 'Aktywowany' ? 'rgba(255, 184, 0, 0.15)' : 'rgba(18, 24, 32, 0.7)', 
                                          borderColor: activeFilter === 'Aktywowany' ? '#FFB800' : 'rgba(255, 255, 255, 0.08)'}}
                                onPress={() => setActiveFilter('Aktywowany')}
                                >
                <Text style = {{color: activeFilter === 'Aktywowany' ? '#FFB800' : '#94A3B8', fontSize: 12, fontWeight: activeFilter === 'Aktywowany' ? 'bold' : '500'}}>
                  {`Aktywowany (${alarmsList.filter((alarmsList) => alarmsList.status === 'Aktywowany').length})`}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style = {{borderRadius: 20, paddingVertical: 6, paddingHorizontal: 14, borderWidth: 1, 
                                          backgroundColor: activeFilter === 'Anulowany' ? 'rgba(255, 184, 0, 0.15)' : 'rgba(18, 24, 32, 0.7)', 
                                          borderColor: activeFilter === 'Anulowany' ? '#FFB800' : 'rgba(255, 255, 255, 0.08)'}}
                                onPress={() => setActiveFilter('Anulowany')}
                                >
                <Text style = {{color: activeFilter === 'Anulowany' ? '#FFB800' : '#94A3B8', fontSize: 12, fontWeight: activeFilter === 'Anulowany' ? 'bold' : '500'}}>
                  {`Anulowany (${alarmsList.filter((alarmsList) => alarmsList.status === 'Anulowany').length})`}
                </Text>
              </TouchableOpacity>
            </View>

            <View style = {styles.alarms_history}>

                <FlatList
                    data={filteredAlarms}
                    contentContainerStyle={filteredAlarms.length === 0 ? { flex: 1, justifyContent: 'center', alignItems: 'center' } : undefined}
                    ListEmptyComponent={
                      <View style = {{alignItems: 'center', paddingVertical: 50}}>
                        <Text style = {{fontSize: 36}}>
                          🛡️
                        </Text>
                        <Text style = {{color: '#94A3B8', fontSize: 15, marginTop: 10}}>
                          Brak zarejestrowanych alarmów.
                        </Text>
                        <Text style = {{color: '#64748B', fontSize: 12, textAlign: 'center'}}>
                          Historia alarmów jest pusta.
                        </Text>
                      </View>
                    }
                    keyExtractor={(item) => item.id}
                    renderItem={({ item }: { item: AlarmItem }) => (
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
                    )}
                />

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

  upper_navigation_bar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  alarms_history: {
    flex: 1,
    backgroundColor: 'rgba(18, 24, 32, 0.8)', 
    borderRadius: 16, 
    borderWidth: 1
  },

  alarms_row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
  },
  
});

export default HistoryScreen;