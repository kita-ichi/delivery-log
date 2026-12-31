/**
 * アプリシェル: 画面ルーティング(自前・軽量)+ 共通UI(タブバー・トースト・車両切替シート)
 * 画面対応: docs/design/画面設計書.md(S-01〜S-11)
 */
import { AppProvider, useApp } from './ui/AppContext'
import { TabBar, Toast, VehicleSheet } from './ui/components'
import { HomeScreen } from './ui/screens/HomeScreen'
import { EarningFormScreen, EarningListScreen, ShiftStartScreen } from './ui/screens/EarningScreens'
import { BulkScreen } from './ui/screens/BulkScreen'
import { CostScreen } from './ui/screens/CostScreen'
import { GoalScreen } from './ui/screens/GoalScreen'
import { FuelDetailScreen, FuelNewScreen } from './ui/screens/FuelFormScreens'
import { FuelHistoryScreen } from './ui/screens/FuelHistoryScreen'
import { MaintDetailScreen, MaintHistoryScreen, MaintNewScreen } from './ui/screens/MaintScreens'
import { GraphScreen } from './ui/screens/GraphScreen'
import { VehiclesScreen } from './ui/screens/VehiclesScreen'
import { SettingsScreen } from './ui/screens/SettingsScreen'
import { SyncRunner } from './ui/SyncRunner'
import { SyncScreen } from './ui/screens/SyncScreen'
import { TempRunner } from './ui/TempRunner'
import { TempScreen } from './ui/screens/TempScreen'
import { ReminderItemScreen, ReminderSettingsScreen } from './ui/screens/ReminderScreens'

/** 起動失敗時のエラー画面(DBが開けない等。白画面のままにしない) */
function InitErrorScreen() {
  return (
    <section className="screen">
      <div className="body-pad" style={{ gap: 12, paddingTop: 48 }}>
        <div className="empty-state">
          <p style={{ fontWeight: 700, fontSize: 16, margin: '0 0 8px' }}>
            データを読み込めませんでした
          </p>
          <p style={{ margin: 0 }}>
            データベースを開けませんでした。ブラウザのプライベートモード(シークレットモード)では利用できない場合があります。
            <br />
            通常モードで開き直すか、再読み込みをお試しください。
          </p>
        </div>
        <button className="btn secondary" onClick={() => window.location.reload()}>
          再読み込み
        </button>
      </div>
    </section>
  )
}

function CurrentScreen() {
  const { route, ready, initError, vehicles } = useApp()
  if (initError) return <InitErrorScreen />
  if (!ready) return null

  // オンボーディング: 車両0台の間は車両登録(S-08)に固定
  // 設定だけは開ける(最初にバックアップを読み込めるように)
  if (vehicles.length === 0 && route.name !== 'settings' && route.name !== 'sync') {
    return <VehiclesScreen openFormOnMount />
  }

  switch (route.name) {
    case 'home':
      return <HomeScreen />
    case 'earning-list':
      return <EarningListScreen />
    case 'earning-form':
      return <EarningFormScreen id={route.id} finish={route.finish} key={route.id ?? 'new'} />
    case 'bulk':
      return <BulkScreen />
    case 'shift-start':
      return <ShiftStartScreen />
    case 'costs':
      return <CostScreen />
    case 'goals':
      return <GoalScreen />
    case 'fuel-new':
      return <FuelNewScreen />
    case 'fuel-list':
      return <FuelHistoryScreen />
    case 'fuel-detail':
      return <FuelDetailScreen id={route.id} key={route.id} />
    case 'maint-new':
      // リマインダー(S-01 のバー / S-10a)から開いた場合は種別をプリセットし、✕ は呼び出し元へ戻す
      return <MaintNewScreen preset={route.preset} from={route.from} />
    case 'maint-list':
      return <MaintHistoryScreen />
    case 'maint-detail':
      return <MaintDetailScreen id={route.id} key={route.id} />
    case 'graph':
      return <GraphScreen />
    case 'vehicles':
      return <VehiclesScreen openFormOnMount={route.openForm} />
    case 'settings':
      return <SettingsScreen />
    case 'sync':
      return <SyncScreen />
    case 'temp':
      return <TempScreen />
    case 'reminders':
      return <ReminderSettingsScreen />
    case 'reminder-item':
      return <ReminderItemScreen ruleId={route.ruleId} key={route.ruleId ?? 'new'} />
  }
}

function Shell() {
  const { route } = useApp()
  return (
    <div className="app">
      {/* key でルートごとに main を作り直し、スクロール位置をリセットする */}
      <main className="app-main" key={JSON.stringify(route)}>
        <CurrentScreen />
      </main>
      <TabBar />
      <VehicleSheet />
      <Toast />
      <SyncRunner />
      <TempRunner />
    </div>
  )
}

function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  )
}

export default App
