/**
 * S-09 設定・データ管理
 * - 車両管理への導線(登録台数・選択中車両名)
 * - バックアップ: JSONバックアップ / 給油記録CSV / メンテ記録CSV のエクスポート(F-11)。
 *   注記に最終バックアップ日を表示(JSONバックアップ時に記録)
 * - リマインダー設定(F-12)への導線: 選択中車両の有効件数・超過/そろそろ件数を表示
 * - データインポート: フェーズ2(グレーアウト)
 */
import { useEffect, useRef, useState } from 'react'
import { exportService, type ExportPayload } from '../../db/exportService'
import { deliveryBackup, parseBackup, type ParsedBackup } from '../../db/deliveryBackup'
import { localDateString } from '../../logic/export'
import { formatPhotoSummary } from '../../logic/image'
import {
  reminderRepository,
  settingsRepository,
  vehicleRepository,
} from '../../db/repositories'
import { reminderCountParts } from '../../logic/reminderDisplay'
import { useApp } from '../AppContext'
import { ConfirmDialog } from '../components'
import { downloadTextFile } from '../download'
import { fmtDateFull } from '../format'
import { ChevronRightIcon, DownloadIcon } from '../icons'
import { syncSummary, useSyncState } from '../syncSettings'
import { useTempPlace } from '../tempPlace'

const APP_VERSION = '試作 1.3'

/** エクスポート行(F-11)。DownloadIcon 付きのボタン */
function ExportRow(props: { title: string; sub: string; onClick: () => void; disabled: boolean }) {
  return (
    <button className="row" onClick={props.onClick} disabled={props.disabled}>
      <div className="grow">
        <div style={{ fontWeight: 700 }}>{props.title}</div>
        <div className="sub">{props.sub}</div>
      </div>
      <span className="chev" style={{ display: 'flex' }}>
        <DownloadIcon size={18} />
      </span>
    </button>
  )
}

/** S-09 のリマインダー設定行のサブ文(「ノート ・ 有効 8件 ・ 超過1件」) */
interface ReminderDigest {
  enabled: number
  parts: { key: string; text: string }[]
}

export function SettingsScreen() {
  const { vehicles, selectedVehicle, navigate, showToast, waitForReminderSeed } = useApp()
  const syncState = useSyncState()
  const tempPlace = useTempPlace()
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null)
  const [reminderDigest, setReminderDigest] = useState<ReminderDigest | null>(null)
  const [exporting, setExporting] = useState(false)
  /** 読み込む前の確認待ちのファイル */
  const [pending, setPending] = useState<ParsedBackup | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const readFile = async (file: File | undefined) => {
    if (!file) return
    try {
      setPending(parseBackup(await file.text()))
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ファイルを読めませんでした')
    }
  }
  const restore = async () => {
    if (!pending || exporting) return
    setExporting(true)
    try {
      await deliveryBackup.restore(pending)
      window.location.reload()
    } catch (err) {
      console.error('読み込みに失敗:', err)
      setPending(null)
      setExporting(false)
      showToast('読み込めませんでした。今のデータは変わっていません')
    }
  }
  /** JSONバックアップに愛車の写真(F-22)を含めるか。既定ON */
  const [includePhotos, setIncludePhotos] = useState(true)
  /** 写真の枚数・合計サイズ(画像バイト列は読まない) */
  const [photoSummary, setPhotoSummary] = useState<{ count: number; totalBytes: number } | null>(
    null,
  )

  // 最終バックアップ日時の復元(表示用)
  useEffect(() => {
    settingsRepository
      .getLastBackupAt()
      .then(setLastBackupAt)
      .catch((err) => console.error('最終バックアップ日時の読込に失敗:', err))
  }, [])

  // リマインダーの状況(選択中車両。未記録は件数に出さない = 設定行を数字で埋めない)
  useEffect(() => {
    if (!selectedVehicle) return
    let cancelled = false
    void (async () => {
      try {
        await waitForReminderSeed()
        const status = await reminderRepository.evaluateForVehicle(selectedVehicle.id)
        if (cancelled) return
        setReminderDigest({
          // judgements は有効なルールだけ(無効は判定対象外)= そのまま「有効◯件」
          enabled: status.judgements.length,
          parts: reminderCountParts(status.summary, { includeUnknown: false }),
        })
      } catch (err) {
        console.error('リマインダーの状況の読込に失敗:', err)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectedVehicle, waitForReminderSeed])

  // 写真の容量サマリ(「写真 3枚 ・ 約 620 KB」)
  useEffect(() => {
    vehicleRepository
      .getPhotoStorageSummary()
      .then(setPhotoSummary)
      .catch((err) => console.error('写真の容量集計に失敗:', err))
  }, [])

  const photoCount = photoSummary?.count ?? 0
  const photoLabel =
    formatPhotoSummary(photoCount, photoSummary?.totalBytes ?? 0) ?? '登録された写真はありません'

  /** エクスポート共通フロー: 生成 → ダウンロード → トースト(失敗時はエラートースト) */
  const runExport = async (
    build: () => Promise<ExportPayload>,
    successMessage: string,
    isBackup: boolean,
  ) => {
    if (exporting) return
    setExporting(true)
    try {
      const payload = await build()
      downloadTextFile(payload)
      if (isBackup) setLastBackupAt(new Date().toISOString())
      showToast(successMessage)
    } catch (err) {
      console.error('エクスポートに失敗:', err)
      showToast('エクスポートに失敗しました。もう一度お試しください')
    } finally {
      setExporting(false)
    }
  }

  return (
    <section className="screen">
      <header className="appbar">
        <span className="title">設定・データ管理</span>
      </header>

      <div className="body-pad" style={{ gap: 16 }}>
        <div>
          <h2 className="card-h" style={{ margin: '0 4px 8px' }}>
            車両
          </h2>
          <div className="list">
            <button className="row" onClick={() => navigate({ name: 'vehicles' })}>
              <div className="grow">
                <div style={{ fontWeight: 700 }}>車両管理</div>
                <div className="sub num">
                  登録{vehicles.length}台 ・ 選択中: {selectedVehicle?.name ?? '—'}
                </div>
              </div>
              <ChevronRightIcon size={18} className="chev" />
            </button>
          </div>
        </div>

        <div>
          <h2 className="card-h" style={{ margin: '0 4px 8px' }}>
            バックアップ
          </h2>
          <div className="list">
            <ExportRow
              title="JSONバックアップを書き出す"
              sub="全データの完全バックアップ(インポート用)"
              disabled={exporting}
              onClick={() =>
                void runExport(
                  () => deliveryBackup.exportJson(includePhotos),
                  includePhotos && photoCount > 0
                    ? `JSONバックアップを書き出しました(写真${photoCount}枚を含む)`
                    : 'JSONバックアップを書き出しました',
                  true,
                )
              }
            />
            {/* 愛車の写真(F-22)をバックアップに含めるか。OFF にすると軽いファイルになる */}
            <div className="row static">
              <div className="grow">
                <div style={{ fontWeight: 700 }}>写真を含める</div>
                <div className="sub num">{photoLabel}</div>
              </div>
              <span className="switch">
                <input
                  type="checkbox"
                  checked={includePhotos && photoCount > 0}
                  disabled={photoCount === 0}
                  onChange={(e) => setIncludePhotos(e.target.checked)}
                  aria-label="JSONバックアップに写真を含める"
                />
                <span className="knob" />
              </span>
            </div>
            <ExportRow
              title="売上CSV"
              sub="表計算ソフトで開ける形式(全車両)"
              disabled={exporting}
              onClick={() =>
                void runExport(() => deliveryBackup.exportEarningsCsv(), '売上CSVを書き出しました', false)
              }
            />
            <ExportRow
              title="給油記録CSV"
              sub="表計算ソフトで開ける形式(全車両)"
              disabled={exporting}
              onClick={() =>
                void runExport(() => exportService.exportFuelCsv(), '給油記録CSVを書き出しました', false)
              }
            />
            <ExportRow
              title="メンテ記録CSV"
              sub="表計算ソフトで開ける形式(全車両)"
              disabled={exporting}
              onClick={() =>
                void runExport(
                  () => exportService.exportMaintenanceCsv(),
                  'メンテ記録CSVを書き出しました',
                  false,
                )
              }
            />
            <button
              className="row"
              disabled={exporting}
              onClick={() => fileRef.current?.click()}
            >
              <div className="grow">
                <div style={{ fontWeight: 700 }}>バックアップを読み込む</div>
                <div className="sub">このアプリか「カーメンテ」のJSON。今のデータと入れ替えます</div>
              </div>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              hidden
              aria-label="バックアップのファイル"
              onChange={(e) => {
                void readFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </div>
          <p className="setrow-note" style={{ paddingTop: 8 }}>
            データはこの端末の中だけに保存されています。機種変更や端末故障に備えて、定期的なバックアップをおすすめします(最終バックアップ:{' '}
            {lastBackupAt ? fmtDateFull(localDateString(new Date(lastBackupAt))) : 'まだありません'})。
          </p>
        </div>

        <div>
          <h2 className="card-h" style={{ margin: '0 4px 8px' }}>
            リマインダー
          </h2>
          <div className="list">
            {/* S-10 へ(対象は選択中の車両。切り替えは S-10 内で行う) */}
            <button className="row" onClick={() => navigate({ name: 'reminders' })}>
              <div className="grow">
                <div style={{ fontWeight: 700 }}>リマインダー設定</div>
                <div className="sub num">
                  {/* どの車両の設定に入るのか誤解させないよう車両名を必ず先頭に出す */}
                  {selectedVehicle?.name ?? '—'}
                  {reminderDigest !== null && ` ・ 有効 ${reminderDigest.enabled}件`}
                  {reminderDigest?.parts.map((part) => (
                    <span key={part.key}>
                      {' ・ '}
                      <span className={`rem-count ${part.key}`}>{part.text}</span>
                    </span>
                  ))}
                </div>
              </div>
              <ChevronRightIcon size={18} className="chev" />
            </button>
          </div>
        </div>

        <div>
          <h2 className="card-h" style={{ margin: '0 4px 8px' }}>
            自分の表へ送る
          </h2>
          <div className="list">
            <button className="row" onClick={() => navigate({ name: 'sync' })}>
              <div className="grow">
                <div style={{ fontWeight: 700 }}>表へ送る</div>
                <div className="sub">{syncSummary(syncState)}</div>
              </div>
              <ChevronRightIcon size={18} className="chev" />
            </button>
          </div>
        </div>

        <div>
          <h2 className="card-h" style={{ margin: '0 4px 8px' }}>
            気温
          </h2>
          <div className="list">
            <button className="row" onClick={() => navigate({ name: 'temp' })}>
              <div className="grow">
                <div style={{ fontWeight: 700 }}>最高・最低気温を自動で入れる</div>
                <div className="sub">
                  {tempPlace ? `観測所: ${tempPlace.name}` : '観測所を選ぶと始まります(今は入れていません)'}
                </div>
              </div>
              <ChevronRightIcon size={18} className="chev" />
            </button>
          </div>
        </div>

        <div>
          <h2 className="card-h" style={{ margin: '0 4px 8px' }}>
            アプリ情報
          </h2>
          <div className="list">
            <div className="row static">
              <div className="grow">
                <div style={{ fontWeight: 700 }}>バージョン</div>
              </div>
              <span className="sub num">{APP_VERSION}</span>
            </div>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={pending !== null}
        title="今のデータと入れ替えますか?"
        body={
          pending
            ? `車両${pending.data.vehicles.length}台・給油${pending.data.fuelRecords.length}件・メンテ${pending.data.maintenanceRecords.length}件・売上${pending.earnings.length}件を読み込みます。このアプリに今ある記録は消えます。`
            : ''
        }
        confirmLabel="入れ替える"
        onConfirm={() => void restore()}
        onCancel={() => setPending(null)}
      />
    </section>
  )
}
