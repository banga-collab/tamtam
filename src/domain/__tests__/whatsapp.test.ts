import { expect, test } from "vitest";
import { waNumber } from "@/lib/whatsapp";
test("numéros marocains", () => {
  expect(waNumber("06 61 23 45 67")).toBe("212661234567");
  expect(waNumber("+212 5 28 00 11 22")).toBe("212528001122");
  expect(waNumber("00212661234567")).toBe("212661234567");
  expect(waNumber("abc")).toBeNull();
  expect(waNumber(null)).toBeNull();
});
