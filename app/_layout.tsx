import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { RobotProvider } from '../context/RobotContext';
import { STORAGE_KEY_IP } from '../config';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    'ShareTechMono-Regular': require('../assets/fonts/ShareTechMono-Regular.ttf'),
    'ExoTwo-Regular':        require('../assets/fonts/ExoTwo-Regular.ttf'),
  });

  useEffect(() => {
    if (fontsLoaded || fontError) SplashScreen.hideAsync();
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <RobotProvider>
      <Stack
        screenOptions={{ headerShown: false, animation: 'fade' }}
        initialRouteName="connect"
      >
        <Stack.Screen name="connect"   />
        <Stack.Screen name="index"     />
        <Stack.Screen name="command"   />
        <Stack.Screen name="navigator" />
      </Stack>
    </RobotProvider>
  );
}