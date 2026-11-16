import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "../../src/lib/csv.js";

describe("parseCsv", () => {
  it("기본", () => expect(parseCsv("a,b\n1,2\n")).toEqual([["a", "b"], ["1", "2"]]));
  it("CRLF 와 BOM, 빈 줄", () => expect(parseCsv("﻿a,b\r\n\r\n1,2")).toEqual([["a", "b"], ["1", "2"]]));
  it("따옴표 안의 쉼표·줄바꿈·따옴표", () => {
    expect(parseCsv('이름,비고\n"pc,1","첫 줄\n둘째 ""줄"""')).toEqual([["이름", "비고"], ["pc,1", '첫 줄\n둘째 "줄"']]);
  });
  it("빈 칸은 빈 문자열", () => expect(parseCsv("a,,c")).toEqual([["a", "", "c"]]));
  it("닫히지 않은 따옴표는 오류", () => expect(() => parseCsv('a,"b')).toThrow());
});

describe("toCsv", () => {
  it("쓴 것을 다시 읽으면 같다", () => {
    const rows = [["이름", "비고"], ["pc,1", '따옴표 " 와\n줄바꿈'], ["x", ""]];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
  it("수식처럼 보이는 칸도 내보냈다가 가져오면 원래 값으로 돌아온다", () => {
    const rows = [["비고"], ["-임시 장비"], ["=A1"]];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
  it("null 은 빈 칸", () => expect(toCsv([["a", null, 3]])).toBe("﻿a,,3\r\n"));
  it("수식으로 읽힐 칸은 글자로 바꾼다", () => expect(toCsv([["=1+1", "-x", "@a"]])).toBe("﻿'=1+1,'-x,'@a\r\n"));
});
