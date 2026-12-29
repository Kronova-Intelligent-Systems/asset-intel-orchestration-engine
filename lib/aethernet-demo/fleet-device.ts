import type { SupabaseClient } from "@supabase/supabase-js"

export interface FleetDevice {
  id: string
  name: string
  deviceType: string
  status: string
  site: string | null
  firmware: string | null
  lastSeen: string | null
  attested: boolean | null
  cargoTempC: number | null
}

interface DeviceRow {
  id: string
  device_name: string
  device_type: string
  status: string
  current_address: string | null
  firmware_version: string | null
  last_seen: string | null
  metadata: Record<string, unknown> | null
}

const CARGO_CLASSES = ["container", "trailer", "sensor"]

/** Lower ranks first: an online device in a cargo class is the natural stand-in for a delivery sensor. */
function rank(device: DeviceRow): number {
  const cargo = CARGO_CLASSES.indexOf(device.device_type)
  const online = device.status === "online" ? 0 : device.status === "alert" ? 1 : 10
  return online + (cargo === -1 ? 5 : cargo)
}

/**
 * Picks one of the signed-in user's registered IoT Command Center devices to act as the delivery sensor.
 * Filters by user id explicitly, so it is safe with the admin client used for API-key calls as well as under RLS.
 * Returns null when the user has no devices or the fleet tables cannot be read, so the demo falls back to its scripted sensor.
 */
export async function pickFleetDevice(supabase: SupabaseClient, userId: string): Promise<FleetDevice | null> {
  try {
    const { data, error } = await supabase
      .from("iot_fleet_devices")
      .select("id, device_name, device_type, status, current_address, firmware_version, last_seen, metadata")
      .eq("user_id", userId)
      .limit(100)
    if (error || !data || data.length === 0) return null

    const [device] = [...(data as unknown as DeviceRow[])].sort(
      (a, b) => rank(a) - rank(b) || (b.last_seen ?? "").localeCompare(a.last_seen ?? ""),
    )

    const { data: reading } = await supabase
      .from("iot_fleet_telemetry")
      .select("cargo_temperature")
      .eq("device_id", device.id)
      .order("recorded_at", { ascending: false })
      .limit(1)
      .maybeSingle()

    const site = device.metadata?.site
    const attested = device.metadata?.attested
    const temperature = reading?.cargo_temperature
    return {
      id: device.id,
      name: device.device_name,
      deviceType: device.device_type,
      status: device.status,
      site: typeof site === "string" && site.length > 0 ? site : device.current_address,
      firmware: device.firmware_version,
      lastSeen: device.last_seen,
      attested: typeof attested === "boolean" ? attested : null,
      cargoTempC: typeof temperature === "number" ? temperature : null,
    }
  } catch {
    return null
  }
}
