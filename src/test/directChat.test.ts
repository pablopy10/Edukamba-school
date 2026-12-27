import { describe, expect, it } from "vitest";
import { chatPathForContact } from "@/lib/directChat";

describe("chatPathForContact", () => {
  it("encodes the profile id in the chat deep link", () => {
    expect(chatPathForContact("abc-123")).toBe("/chat?to=abc-123");
    expect(chatPathForContact("id with space")).toBe("/chat?to=id%20with%20space");
  });
});
