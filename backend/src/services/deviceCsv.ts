// 장비 대장을 CSV 로 내보내고 가져온다. 엑셀 대장에서 옮겨 오거나 엑셀로 다시 볼 때 쓴다.
import { type DeviceStatus, type DeviceType, Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { badRequest, conflict } from "../errors.js";
import { parseCsv, toCsv } from "../lib/csv.js";
import { intToIp, ipToInt, normalizeMac } from "../lib/ip.js";

export const TYPE_LABEL: Record<DeviceType, string> = { PC: "PC", SERVER: "서버", PRINTER: "프린터", NETWORK: "네트워크 장비", OTHER: "기타" };
export const STATUS_LABEL: Record<DeviceStatus, string> = { IN_USE: "사용 중", STORAGE: "보관", RETIRED: "폐기" };

const COLUMNS = ["이름", "종류", "상태", "MAC", "사용자", "부서", "제조사", "모델", "위치", "자산번호", "도입일", "IP", "비고"] as const;
type Column = (typeof COLUMNS)[number];

export async function exportDevicesCsv(): Promise<string> {
  const devices = await prisma.device.findMany({
    orderBy: { id: "asc" },
    include: { department: true, allocations: { orderBy: { ipInt: "asc" } } },
  });
  const rows = devices.map((d) => [
    d.name,
    TYPE_LABEL[d.type],
    STATUS_LABEL[d.status],
    d.mac,
    d.owner,
    d.department?.name,
    d.vendor,
    d.model,
    d.location,
    d.assetTag,
    d.purchasedAt?.toISOString().slice(0, 10),
    d.allocations.map((a) => a.ip).join(";"), // IP 가 여러 개면 ; 로 잇는다
    d.note,
  ]);
  return toCsv([[...COLUMNS], ...rows]);
}

export interface ImportRowResult {
  line: number; // CSV 파일에서의 줄 번호(머리글이 1)
  name: string;
  errors: string[];
}
export interface ImportResult {
  total: number;
  created: number; // 실제로 만든 장비 수 (미리 보기이거나 오류가 있으면 0)
  ok: boolean;
  rows: ImportRowResult[];
}

// "PC" 또는 "서버" 처럼 코드와 한글 이름을 모두 받는다.
function lookup<T extends string>(labels: Record<T, string>, text: string): T | null {
  const t = text.trim().toLowerCase();
  for (const [code, label] of Object.entries(labels) as [T, string][]) {
    if (code.toLowerCase() === t || label.toLowerCase() === t) return code;
  }
  return null;
}

// 가져오기는 "전부 아니면 전무"다. 한 줄이라도 틀리면 아무것도 넣지 않고 줄마다 이유를 알려 준다.
// dryRun 이면 검사만 하고 넣지 않는다(화면의 "미리 검사").
export async function importDevicesCsv(csvText: string, dryRun: boolean): Promise<ImportResult> {
  let table: string[][];
  try {
    table = parseCsv(csvText);
  } catch (e) {
    throw badRequest((e as Error).message);
  }
  if (table.length < 2) throw badRequest("머리글 줄과 장비 줄이 하나 이상 있어야 합니다");

  const header = table[0].map((h) => h.trim());
  if (!header.includes("이름")) throw badRequest(`머리글에 '이름' 칸이 없습니다. 쓸 수 있는 칸: ${COLUMNS.join(", ")}`);
  const unknown = header.filter((h) => !COLUMNS.includes(h as Column));
  if (unknown.length > 0) throw badRequest(`모르는 칸: ${unknown.join(", ")}`);
  const get = (row: string[], col: Column) => (row[header.indexOf(col)] ?? "").trim();

  // 지금 대장에 있는 값들. 파일 안에서 겹치는 것도 잡기 위해 검사하면서 계속 채워 넣는다.
  const [devices, allocations, departments, subnets] = await Promise.all([
    prisma.device.findMany({ select: { name: true, mac: true, assetTag: true } }),
    prisma.ipAllocation.findMany({ select: { ip: true } }),
    prisma.department.findMany(),
    prisma.subnet.findMany(),
  ]);
  const names = new Set(devices.map((d) => d.name));
  const macs = new Set(devices.map((d) => d.mac).filter(Boolean));
  const tags = new Set(devices.map((d) => d.assetTag).filter(Boolean));
  const ips = new Set(allocations.map((a) => a.ip));
  const deptIdByName = new Map(departments.map((d) => [d.name, d.id]));

  const results: ImportRowResult[] = [];
  const toCreate: Prisma.DeviceCreateInput[] = [];

  table.slice(1).forEach((row, index) => {
    const errors: string[] = [];
    const name = get(row, "이름");
    if (!name) errors.push("이름이 비어 있습니다");
    else if (name.length > 50) errors.push("이름이 50자를 넘습니다");
    else if (names.has(name)) errors.push(`이름이 이미 있습니다: ${name}`);

    const typeText = get(row, "종류");
    const type = typeText ? lookup(TYPE_LABEL, typeText) : "PC";
    if (!type) errors.push(`모르는 종류: ${typeText}`);

    const statusText = get(row, "상태");
    const status = statusText ? lookup(STATUS_LABEL, statusText) : "IN_USE";
    if (!status) errors.push(`모르는 상태: ${statusText}`);

    let mac: string | null = null;
    if (get(row, "MAC")) {
      try {
        mac = normalizeMac(get(row, "MAC"));
        if (macs.has(mac)) errors.push(`MAC 이 이미 있습니다: ${mac}`);
      } catch (e) {
        errors.push((e as Error).message);
      }
    }

    const assetTag = get(row, "자산번호") || null;
    if (assetTag && tags.has(assetTag)) errors.push(`자산번호가 이미 있습니다: ${assetTag}`);

    const deptName = get(row, "부서");
    const departmentId = deptName ? deptIdByName.get(deptName) : undefined;
    if (deptName && departmentId === undefined) errors.push(`없는 부서: ${deptName} (먼저 부서를 만드세요)`);

    const dateText = get(row, "도입일");
    let purchasedAt: Date | null = null;
    if (dateText) {
      purchasedAt = /^\d{4}-\d{2}-\d{2}$/.test(dateText) ? new Date(`${dateText}T00:00:00Z`) : null;
      if (!purchasedAt || Number.isNaN(purchasedAt.getTime())) errors.push(`도입일은 2026-01-31 같은 모양이어야 합니다: ${dateText}`);
    }

    const rowAllocations: { ip: string; ipInt: number; subnet: { connect: { id: number } } }[] = [];
    for (const ipText of get(row, "IP").split(";").map((s) => s.trim()).filter(Boolean)) {
      let ipInt: number;
      try {
        ipInt = ipToInt(ipText);
      } catch (e) {
        errors.push((e as Error).message);
        continue;
      }
      const ip = intToIp(ipInt);
      // 호스트 주소로 쓸 수 있는 범위(네트워크·브로드캐스트 제외)에 있어야 한다.
      const subnet = subnets.find((s) => ipInt > s.networkInt && ipInt < s.broadcastInt);
      if (!subnet) errors.push(`${ip} 은(는) 등록된 서브넷의 호스트 주소가 아닙니다`);
      else if (ips.has(ip)) errors.push(`${ip} 은(는) 이미 할당되어 있습니다`);
      else if (status === "RETIRED") errors.push("폐기한 장비에는 IP 를 줄 수 없습니다");
      else {
        ips.add(ip);
        rowAllocations.push({ ip, ipInt, subnet: { connect: { id: subnet.id } } });
      }
    }

    results.push({ line: index + 2, name, errors });
    if (errors.length === 0) {
      names.add(name);
      if (mac) macs.add(mac);
      if (assetTag) tags.add(assetTag);
      toCreate.push({
        name,
        type: type!,
        status: status!,
        mac,
        assetTag,
        purchasedAt,
        owner: get(row, "사용자") || null,
        vendor: get(row, "제조사") || null,
        model: get(row, "모델") || null,
        location: get(row, "위치") || null,
        note: get(row, "비고") || null,
        ...(departmentId !== undefined && { department: { connect: { id: departmentId } } }),
        allocations: { create: rowAllocations },
      });
    }
  });

  const ok = results.every((r) => r.errors.length === 0);
  if (!ok || dryRun) return { total: results.length, created: 0, ok, rows: results };

  try {
    // 한 트랜잭션: 중간에 실패하면 앞에서 넣은 장비도 모두 취소된다.
    await prisma.$transaction(toCreate.map((data) => prisma.device.create({ data })));
  } catch (e) {
    // 검사와 저장 사이에 다른 사람이 같은 이름·MAC·IP 를 넣은 경우. UNIQUE 제약이 막아 준다.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw conflict("가져오는 사이에 대장이 바뀌어 겹치는 값이 생겼습니다. 다시 검사해 주세요");
    }
    throw e;
  }
  return { total: results.length, created: toCreate.length, ok: true, rows: results };
}
