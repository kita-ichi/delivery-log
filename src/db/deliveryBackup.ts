/**
 * 試作用のバックアップ(書き出しと読み込み)と売上CSV。
 * 読み込みは、この試作のファイルと、元の「カーメンテ」のファイルの両方に対応する。
 * どちらも**全部入れ替え**。1つのトランザクションなので、途中で失敗すれば元のまま残る。
 */
import { db as appDb, type AppDatabase } from './database'
import { createExportService, type ExportPayload } from './exportService'
import {
  createFuelRecordRepository,
  createMaintenanceItemRepository,
  createMaintenanceRepository,
  createReminderRepository,
  createSettingsRepository,
  createVehicleRepository,
} from './repositories'
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  CSV_BOM,
  backupToPhotoBytes,
  csvField,
  localDateString,
  type BackupData,
  type BackupFile,
} from '../logic/export'
import { partsOf } from '../logic/earningParts'
import { parseGoals, type Goals } from '../logic/goals'
import { KEY_GOALS, createDeliveryRepository } from './repositories/deliveryRepository'
import type { EarningRecord, VehicleCostItem } from '../types/models'

const FORMAT = 'delivery-vehicle-log-backup'
const VERSION = 1

interface DeliveryBackup {
  format: typeof FORMAT
  schemaVersion: number
  exportedAt: string
  vehicleLog: BackupFile
  earnings: EarningRecord[]
  costItems: VehicleCostItem[]
  /** 0.7 から。無いファイルは「目標なし」として読む */
  goals?: Goals
}

type Row = Record<string, unknown>
const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isNumOrNull = (v: unknown) => v === null || (isNum(v) && v >= 0)

function rows<T>(value: unknown, label: string, check: (r: Row) => boolean): T[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || !value.every((r) => isRow(r) && check(r))) {
    throw new Error(`${label}のデータが正しくありません`)
  }
  return value as T[]
}

export interface ParsedBackup {
  data: BackupData
  earnings: EarningRecord[]
  costItems: VehicleCostItem[]
  goals: Goals
}

/** ファイルの中身を確かめる。おかしければ Error(この時点では何も書き換えない) */
export function parseBackup(text: string): ParsedBackup {
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    throw new Error('JSONファイルとして読めません')
  }
  if (!isRow(file)) throw new Error('バックアップのファイルではありません')
  const own = file.format === FORMAT
  if (own && !(isNum(file.schemaVersion) && file.schemaVersion <= VERSION)) {
    throw new Error('新しい版で作られたファイルのため読めません')
  }
  const log = own ? file.vehicleLog : file
  if (!isRow(log) || log.format !== BACKUP_FORMAT || !isRow(log.data)) {
    throw new Error('バックアップのファイルではありません')
  }
  if (!(isNum(log.schemaVersion) && log.schemaVersion <= BACKUP_SCHEMA_VERSION)) {
    throw new Error('新しい版で作られたファイルのため読めません')
  }
  const d = log.data
  const id = (r: Row) => typeof r.id === 'string' && r.id !== ''
  const dated = (r: Row) => id(r) && typeof r.date === 'string' && typeof r.vehicleId === 'string'
  const vehicles = rows<BackupData['vehicles'][number]>(
    d.vehicles,
    '車両',
    (r) => id(r) && typeof r.name === 'string',
  )
  if (vehicles.length === 0) throw new Error('車両が1台も入っていません')
  const known = new Set(vehicles.map((v) => v.id))
  const owned = (r: Row) => id(r) && known.has(r.vehicleId as string)
  const settings = isRow(d.settings) ? d.settings : {}
  const ids = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  return {
    data: {
      vehicles,
      fuelRecords: rows(
        d.fuelRecords,
        '給油',
        (r) => dated(r) && owned(r) && isNum(r.odo) && isNum(r.fuelAmount),
      ),
      maintenanceRecords: rows(d.maintenanceRecords, 'メンテ', (r) => dated(r) && owned(r)),
      maintenanceItems: rows(d.maintenanceItems, 'メンテ項目', owned),
      reminderRules: rows(d.reminderRules, 'お知らせ', owned),
      settings: {
        selectedVehicleId:
          typeof settings.selectedVehicleId === 'string' ? settings.selectedVehicleId : null,
        lastBackupAt: typeof settings.lastBackupAt === 'string' ? settings.lastBackupAt : null,
        reminderSeededVehicleIds: ids(settings.reminderSeededVehicleIds),
        itemSeededVehicleIds: ids(settings.itemSeededVehicleIds),
      },
      vehiclePhotos: rows(
        d.vehiclePhotos,
        '写真',
        (r) => known.has(r.vehicleId as string) && typeof r.dataBase64 === 'string',
      ),
    },
    earnings: own
      ? rows(
          file.earnings,
          '売上',
          (r) =>
            dated(r) &&
            owned(r) &&
            isNum(r.amount) &&
            r.amount >= 0 &&
            isNumOrNull(r.count) &&
            isNumOrNull(r.minutes) &&
            isNumOrNull(r.distanceKm) &&
            [r.startOdo, r.endOdo, r.breakMinutes].every(
              (v) => v === undefined || (isNum(v) && v >= 0),
            ) &&
            [r.startTime, r.endTime].every((v) => v === undefined || typeof v === 'string') &&
            (r.weather === undefined ||
              (Array.isArray(r.weather) && r.weather.every((w) => typeof w === 'string'))) &&
            (r.temp === undefined ||
              (isRow(r.temp) &&
                isNum(r.temp.max) &&
                isNum(r.temp.min) &&
                ['sofar', 'day', 'hand'].includes(r.temp.state as string))) &&
            (r.parts === undefined ||
              (Array.isArray(r.parts) &&
                r.parts.length > 0 &&
                r.parts.every(
                  (p) =>
                    isRow(p) &&
                    typeof p.service === 'string' &&
                    isNum(p.amount) &&
                    p.amount >= 0 &&
                    isNumOrNull(p.count),
                ))),
        )
      : [],
    costItems: own
      ? rows(
          file.costItems,
          '車両費',
          (r) =>
            owned(r) &&
            typeof r.name === 'string' &&
            isNum(r.cost) &&
            r.cost >= 0 &&
            isNum(r.interval) &&
            r.interval > 0 &&
            (r.basis === 'km' || r.basis === 'month'),
        )
      : [],
    goals: parseGoals(own ? file.goals : undefined),
  }
}

export function createDeliveryBackup(db: AppDatabase) {
  const base = createExportService({
    vehicles: createVehicleRepository(db),
    fuelRecords: createFuelRecordRepository(db),
    maintenance: createMaintenanceRepository(db),
    maintenanceItems: createMaintenanceItemRepository(db),
    reminders: createReminderRepository(db),
    settings: createSettingsRepository(db),
  })
  return {
    async exportJson(includePhotos: boolean, now = new Date()): Promise<ExportPayload> {
      const vehicleLog = JSON.parse((await base.exportBackupJson(now, { includePhotos })).content)
      const file: DeliveryBackup = {
        format: FORMAT,
        schemaVersion: VERSION,
        exportedAt: now.toISOString(),
        vehicleLog,
        earnings: await db.earnings.toArray(),
        costItems: await db.costItems.toArray(),
        goals: await createDeliveryRepository(db).getGoals(),
      }
      return {
        filename: `delivery-log-backup-${localDateString(now)}.json`,
        content: JSON.stringify(file, null, 2),
        mimeType: 'application/json',
      }
    },

    async exportEarningsCsv(now = new Date()): Promise<ExportPayload> {
      const names = new Map((await db.vehicles.toArray()).map((v) => [v.id, v.name]))
      const list = (await db.earnings.toArray()).sort((a, b) => a.date.localeCompare(b.date))
      const table = [
        ['日付', '車両名', 'サービス', '売上(円)', '件数', '稼働時間(分)', '距離(km)', '開始メーター', '終了メーター', '開始時刻', '終了時刻', '休憩(分)', '天気', '最高気温', '最低気温', '内訳', 'メモ'],
        ...list.map((r) => [
          r.date,
          names.get(r.vehicleId),
          r.service,
          r.amount,
          r.count,
          r.minutes,
          r.distanceKm,
          r.startOdo,
          r.endOdo,
          r.startTime,
          r.endTime,
          r.breakMinutes,
          r.weather?.join('・'),
          r.temp?.max,
          r.temp?.min,
          partsOf(r)
            .map((p) => `${p.service} ${p.amount}円${p.count === null ? '' : ` ${p.count}件`}`)
            .join(' / '),
          r.memo,
        ]),
      ]
      return {
        filename: `delivery-log-earnings-${localDateString(now)}.csv`,
        content: CSV_BOM + table.map((row) => row.map(csvField).join(',')).join('\r\n'),
        mimeType: 'text/csv',
      }
    },

    /** 今のデータを全部消して、ファイルの中身に入れ替える */
    async restore({ data, earnings, costItems, goals }: ParsedBackup): Promise<void> {
      const photos = (data.vehiclePhotos ?? []).map((p) => {
        const { dataBase64: _, ...meta } = p
        const bytes = backupToPhotoBytes(p)
        return { ...meta, blob: new Blob([bytes as BlobPart], { type: p.mimeType }) }
      })
      // 写真の無いファイルなら「写真あり」の印も外す
      const withPhoto = new Set(photos.map((p) => p.vehicleId))
      const vehicles = data.vehicles.map((v) => {
        if (withPhoto.has(v.id)) return v
        const { photoUpdatedAt: _, ...rest } = v
        return rest
      })
      await db.transaction('rw', db.tables, async () => {
        await Promise.all(db.tables.map((t) => t.clear()))
        await db.vehicles.bulkAdd(vehicles)
        await db.fuelRecords.bulkAdd(data.fuelRecords)
        await db.maintenanceRecords.bulkAdd(data.maintenanceRecords)
        await db.maintenanceItems.bulkAdd(data.maintenanceItems)
        await db.reminderRules.bulkAdd(data.reminderRules)
        await db.vehiclePhotos.bulkAdd(photos)
        await db.earnings.bulkAdd(earnings)
        await db.costItems.bulkAdd(costItems)
        await db.settings.bulkAdd(
          Object.entries(data.settings).map(([key, value]) => ({ key, value })),
        )
        await db.settings.put({ key: KEY_GOALS, value: goals })
      })
    },
  }
}

export const deliveryBackup = createDeliveryBackup(appDb)
