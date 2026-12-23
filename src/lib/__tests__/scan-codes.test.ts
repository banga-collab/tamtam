import { describe, expect, it } from "vitest";
import { checkDigitOk, clean } from "../scan-codes";

describe("scanned codes", () => {
  it("accepts real shop barcodes and refuses one wrong digit", () => {
    expect(checkDigitOk("4006381333931")).toBe(true);
    expect(checkDigitOk("4006381333937")).toBe(false);
    expect(checkDigitOk("96385074")).toBe(true);
    expect(checkDigitOk("036000291452")).toBe(true);
  });
  it("lets other codes through", () => {
    expect(checkDigitOk("TP1A2B3C4D")).toBe(true);
    expect(checkDigitOk("12345")).toBe(true);
  });
  it("reads a code typed on a French keyboard", () => {
    expect(clean("'àà-\"_&\"\"\"ç\"&")).toBe("4006381333931");
    expect(clean("TP&Q\"B'C(D")).toBe("TP1A3B4C5D");
    expect(clean(" 4006381333931\r")).toBe("4006381333931");
  });
});
