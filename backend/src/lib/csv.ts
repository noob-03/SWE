// 아주 작은 CSV 읽기·쓰기. 엑셀이 만드는 CSV 규칙만 다룬다.
//   - 칸은 쉼표로 나눈다
//   - 쉼표·따옴표·줄바꿈이 든 칸은 큰따옴표로 감싸고, 안의 따옴표는 두 번 쓴다("")
//   - 줄 끝은 \n 또는 \r\n

export function parseCsv(text: string): string[][] {
  // 엑셀이 UTF-8 파일 맨 앞에 붙이는 BOM 은 버린다.
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'; // "" 는 따옴표 한 글자
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (inQuotes) throw new Error("CSV 의 따옴표가 닫히지 않았습니다");
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  // 완전히 빈 줄은 버린다. 내보낼 때 수식 방지용으로 붙인 ' 는 다시 뗀다(toCsv 참고).
  return rows.filter((r) => r.some((c) => c.trim() !== "")).map((r) => r.map((c) => (/^'[=+\-@]/.test(c) ? c.slice(1) : c)));
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const quote = (value: string | number | null | undefined) => {
    let s = value === null || value === undefined ? "" : String(value);
    // 엑셀은 =, +, -, @ 로 시작하는 칸을 수식으로 실행한다. 앞에 ' 를 붙여 글자로 읽게 한다.
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // 맨 앞의 BOM 이 있어야 엑셀이 한글을 깨뜨리지 않는다.
  return "﻿" + rows.map((r) => r.map(quote).join(",")).join("\r\n") + "\r\n";
}
