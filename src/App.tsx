import React from 'react';
import { SathiProvider, useSathi } from './context/SathiContext';
import { OnboardingFlow } from './components/OnboardingFlow';
import { AppShell } from './components/AppShell';
import { HomePage } from './pages/HomePage';
import { VoiceAssistantPage } from './pages/VoiceAssistantPage';
import { BillsPage } from './pages/BillsPage';
import { MessagesPage } from './pages/MessagesPage';
import { TravelPage } from './pages/TravelPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { SettingsPage } from './pages/SettingsPage';

const SathiRouter: React.FC = () => {
  const { prefs, activePage } = useSathi();

  if (!prefs.onboardingComplete) {
    return <OnboardingFlow />;
  }

  return (
    <AppShell>
      {activePage === 'home' && <HomePage />}
      {activePage === 'voice' && <VoiceAssistantPage />}
      {activePage === 'bills' && <BillsPage />}
      {activePage === 'messages' && <MessagesPage />}
      {activePage === 'travel' && <TravelPage />}
      {activePage === 'notifications' && <NotificationsPage />}
      {activePage === 'settings' && <SettingsPage />}
    </AppShell>
  );
};

export default function App() {
  return (
    <SathiProvider>
      <SathiRouter />
    </SathiProvider>
  );
}
