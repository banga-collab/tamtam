import { describe, expect, it } from "vitest";
import { checkDigitOk, clean, codeAtEnd } from "../scan-codes";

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

  it("finds the code after letters or figures already typed", () => {
    const known = (c: string) => ["TPF18F558E", "6111111111117"].includes(c);
    expect(codeAtEnd("TPF18F558E", known)).toBe("TPF18F558E");
    expect(codeAtEnd("pouTPF18F558E", known)).toBe("TPF18F558E");
    expect(codeAtEnd("56111111111117", known)).toBe("6111111111117");
    expect(codeAtEnd("lait5449000000996", known)).toBe("5449000000996");
    expect(codeAtEnd("poulet", known)).toBeNull();
    expect(codeAtEnd("12,5", known)).toBeNull();
  });
});
