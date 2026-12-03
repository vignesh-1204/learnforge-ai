import { expect, test } from "@playwright/test";

const RESPONSIVE_VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 375, height: 812 },
  { width: 430, height: 932 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

test.describe("LearnForge AI — Complete Studio, PDF Upload & Multi-Viewport Audit", () => {
  test("verifies all remaining studios, PDF file upload, error boundaries, and 8 responsive breakpoints", async ({
    page,
  }, testInfo) => {
    test.setTimeout(240_000);
    // Run responsive sweep only once on desktop-chrome to avoid redundant 2x runtime
    test.skip(testInfo.project.name !== "desktop-chrome", "Desktop project drives full 8-viewport matrix");

    const consoleErrors: string[] = [];
    const httpErrors: string[] = [];
    let checkingIntentional404 = false;

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        if (checkingIntentional404 && msg.text().includes("404 (Not Found)")) {
          return;
        }
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      consoleErrors.push(err.message);
    });
    page.on("response", (res) => {
      // Allow intentional 404 verification on the /nonexistent-route check
      if (res.status() >= 400 && !res.url().includes("nonexistent-check")) {
        httpErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    const unique = `audit-${Date.now()}`;
    const email = `audit-${unique}@learnforge.test`;

    // 1. Register & enter workspace
    await page.goto("/signup");
    await page.getByLabel("Full name").fill("Grace Hopper");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill("AuditPass123!");
    await page.getByRole("button", { name: "Create Free Account" }).click();
    await page.waitForURL("**/dashboard");

    // 2. Create Study Set & upload a real PDF via file input
    await page.getByRole("button", { name: "New Study Set" }).first().click();
    await page.getByLabel("Title").fill(`Compiler Systems ${unique}`);
    await page.getByRole("button", { name: "Create Study Set" }).click();
    await page.getByRole("link", { name: `Compiler Systems ${unique}` }).click();
    await page.waitForURL("**/study-sets/*");

    const { PDFDocument } = await import("pdf-lib");
    const pdfDoc = await PDFDocument.create();
    const p1 = pdfDoc.addPage();
    p1.drawText("Lexical analysis converts source characters into token streams for parsing.");
    const pdfBytes = Buffer.from(await pdfDoc.save());

    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: "compilers-ch1.pdf",
      mimeType: "application/pdf",
      buffer: pdfBytes,
    });
    await expect(
      page.getByRole("button", { name: "compilers-ch1.pdf", exact: true })
    ).toBeVisible({ timeout: 25000 });

    // 3. Visit and exercise remaining studios
    const studioRoutes = [
      "/tutor",
      "/lecture-studio",
      "/roleplay",
      "/arcade",
      "/audio",
      "/explainer",
      "/settings",
    ];
    for (const route of studioRoutes) {
      await page.goto(route);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    }

    // Exercise Visual Explainer generation
    await page.goto("/explainer");
    await page.getByPlaceholder(/Concept to animate/i).fill("Tokenization Pipeline");
    await page.getByRole("button", { name: "Generate Animated Explainer" }).click();
    await expect(page.locator("canvas")).toBeVisible({ timeout: 25000 });

    // Exercise Audio Recap generation
    await page.goto("/audio");
    await page.getByPlaceholder(/Recap title/i).fill("Compiler Recap");
    await page.getByRole("button", { name: "Generate Audio" }).click();
    await expect(page.getByText(/Compiler Recap/i).first()).toBeVisible({ timeout: 25000 });

    // Exercise Roleplay start
    await page.goto("/roleplay");
    await page.getByRole("button", { name: "Start Roleplay" }).click();
    await expect(page.getByPlaceholder(/Respond in character/i)).toBeVisible({ timeout: 25000 });

    // 4. Styled 404 check
    checkingIntentional404 = true;
    const notFoundRes = await page.goto("/nonexistent-check");
    expect(notFoundRes?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    checkingIntentional404 = false;

    // 5. Check all 8 responsive breakpoints across key pages for zero horizontal overflow
    const auditRoutes = ["/", "/dashboard", "/flashcards", "/settings", "/planner"];
    for (const vp of RESPONSIVE_VIEWPORTS) {
      await page.setViewportSize(vp);
      for (const route of auditRoutes) {
        await page.goto(route);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4
        );
        expect(overflow, `Overflow detected on ${route} at ${vp.width}x${vp.height}`).toBe(false);
      }
    }

    expect(consoleErrors).toEqual([]);
    expect(httpErrors).toEqual([]);
  });
});
