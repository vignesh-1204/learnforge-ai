import { expect, test } from "@playwright/test";

test.describe("LearnForge AI — End-to-End Critical User Journeys", () => {
  test("full authenticated study workflow, persistence, isolation & zero console errors", async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(150_000);
    const consoleErrors: string[] = [];
    const serverErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      consoleErrors.push(err.message);
    });
    page.on("response", (res) => {
      if (res.status() >= 400) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    const unique = `${testInfo.project.name.replace(/[^a-z0-9]/gi, "")}-${Date.now()}`;
    const userAEmail = `e2e-${unique}@learnforge.test`;
    const isMobile = (page.viewportSize()?.width ?? 1440) < 768;

    // 1. Landing Page
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    // Verify no horizontal overflow on landing page
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4
    );
    expect(hasOverflow).toBe(false);

    // 2. Sign up new user
    await page.goto("/signup");
    await page.getByLabel("Full name").fill("Ada Tester");
    await page.getByLabel("Email address").fill(userAEmail);
    await page.getByLabel("Password").fill("StrongPass123!");
    await page.getByRole("button", { name: "Create Free Account" }).click();
    await page.waitForURL("**/dashboard");
    await expect(page.getByRole("heading", { name: /Welcome back, Ada/i })).toBeVisible();

    if (isMobile) {
      await page.getByRole("button", { name: "Open menu" }).click();
      await expect(page.getByRole("dialog", { name: "Mobile Navigation Menu" })).toBeVisible();
      await page.getByRole("button", { name: "Close navigation menu" }).click();
    }

    // 3. Create Study Set from Dashboard
    await page.getByRole("button", { name: "New Study Set" }).first().click();
    await expect(page.getByRole("dialog", { name: "Create New Study Set" })).toBeVisible();
    await page.getByLabel("Title").fill(`Neurobiology ${unique}`);
    await page.getByLabel("Subject Tag").fill("Biology");
    await page.getByRole("button", { name: "Create Study Set" }).click();

    const setCardLink = page.getByRole("link", { name: `Neurobiology ${unique}` });
    await expect(setCardLink).toBeVisible();
    await setCardLink.click();
    await page.waitForURL("**/study-sets/*");
    const studySetUrl = page.url();
    const studySetId = studySetUrl.split("/study-sets/")[1]?.split("?")[0] ?? "";
    expect(studySetId.length).toBeGreaterThan(10);

    // 4. Ingest Source Document (Text/Transcript ingestion)
    await page.getByRole("button", { name: "Paste Text / Transcript" }).click();
    await page.getByPlaceholder("Source title (optional)").fill("Synaptic Mechanisms Notes");
    await page
      .getByPlaceholder(/Paste lecture transcript/i)
      .fill(
        "Long-term potentiation (LTP) is mediated by NMDA glutamate receptors allowing calcium ion influx into dendritic spines. ATP synthase converts the mitochondrial proton motive force into ATP via chemiosmosis."
      );
    await page.getByRole("button", { name: "Ingest Source" }).click();
    await expect(
      page.getByRole("button", { name: "Synaptic Mechanisms Notes", exact: true })
    ).toBeVisible({ timeout: 20000 });

    // 5. Generate AI Notes + Persistence across reload + Citation Jump
    await page.getByRole("button", { name: /AI Notes/i }).click();
    await page.getByRole("button", { name: "Generate AI Notes" }).click();
    await expect(page.getByRole("button", { name: /p\.1/i }).first()).toBeVisible({ timeout: 25000 });

    await page.reload();
    await page.getByRole("button", { name: /AI Notes/i }).click();
    await expect(page.getByRole("button", { name: /p\.1/i }).first()).toBeVisible();
    await page.getByRole("button", { name: /p\.1/i }).first().click();
    await expect(page.getByText(/Cited Excerpt/i)).toBeVisible();

    // 6. Nova Tutor grounded message
    await page.getByRole("button", { name: "Nova Tutor" }).click();
    await page.getByPlaceholder(/Ask Nova/i).fill("How do NMDA receptors relate to ATP synthase?");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(page.getByText(/NMDA|chemiosmosis/i).first()).toBeVisible();

    // 7. Tutor Me interactive whiteboard
    await page.getByRole("button", { name: /Tutor Me Slides/i }).click();
    await page.getByRole("button", { name: "Start Interactive Lesson" }).click();
    await expect(page.getByText(/Slide 1 of/i)).toBeVisible();

    // 8. Flashcards: create deck, AI generate cards, review & FSRS persistence
    await page.goto("/flashcards");
    await page.getByPlaceholder("New deck title...").fill(`Neuro Deck ${unique}`);
    await page.getByRole("button", { name: "Create Deck" }).click();
    await expect(page.getByRole("button", { name: `Neuro Deck ${unique}` })).toBeVisible();
    await page.getByRole("button", { name: "AI Generate" }).click();
    await expect(page.getByText(/Queue: \d+ card/i)).toBeVisible();
    await page.getByRole("button", { name: /3\. Good/i }).click();
    await expect(page.getByText(/FSRS-6 schedule updated/i)).toBeVisible();

    await page.reload();
    const studiedText = await page.locator("section").first().innerText();
    expect(studiedText).toMatch(/Studied/i);

    // 9. Quizzes: Generate & Submit
    await page.goto("/quizzes");
    await page.getByRole("button", { name: "Generate Quiz" }).click();
    await expect(page.getByRole("button", { name: "Submit Assessment" })).toBeVisible();
    await page.getByRole("button", { name: "Submit Assessment" }).click();
    await expect(page.getByText(/Score:/i)).toBeVisible();

    // 10. Assignment Grader: Save rubric + submit draft + verify disclaimer
    await page.goto("/grader");
    await page.getByRole("button", { name: "Save Rubric" }).click();
    await page
      .getByPlaceholder(/Paste your essay/i)
      .fill(
        "Long-term potentiation strengthens synaptic transmission via NMDA receptors triggering downstream calcium-dependent kinases and receptor insertion."
      );
    await page.getByRole("button", { name: "Evaluate Against Rubric" }).click();
    await expect(page.getByText(/AI-Suggested Evaluation Disclaimer/i)).toBeVisible();

    // 11. Mini-Apps Sandbox Security Verification
    await page.goto("/mini-apps");
    await page.getByPlaceholder(/Simulator title/i).fill("Action Potential Curve");
    await page.getByPlaceholder(/Describe interactive/i).fill("Visualize depolarization threshold");
    await page.getByRole("button", { name: "Build App" }).click();
    const iframe = page.locator('iframe[title="Action Potential Curve"]');
    await expect(iframe).toBeVisible();
    const sandboxAttr = await iframe.getAttribute("sandbox");
    expect(sandboxAttr).toBe("allow-scripts");

    // 12. Planner & Exam Readiness Transparency
    await page.goto("/planner");
    await page.getByPlaceholder(/Exam or Course Plan Title/i).fill("Midterm Biology");
    await page.getByRole("button", { name: "Create Plan" }).click();
    await expect(page.getByText(/Exam Readiness Indicator/i)).toBeVisible();
    await expect(page.getByText(/0\.40 \* FSRS Retrievability/i)).toBeVisible();

    // 13. Dashboard XP persisted from Quiz / FSRS / Arcade
    await page.goto("/dashboard");
    await expect(page.getByText(/Recent Verified Activity/i)).toBeVisible();
    await expect(page.getByText(/\+\d+ XP/i).first()).toBeVisible();

    // 14. Cross-User Authorization Isolation Check (User B cannot access User A's Study Set)
    const userBContext = await browser.newContext();
    const userBPage = await userBContext.newPage();
    await userBPage.goto("/signup");
    await userBPage.getByLabel("Full name").fill("Eve Attacker");
    await userBPage.getByLabel("Email address").fill(`eve-${unique}@learnforge.test`);
    await userBPage.getByLabel("Password").fill("StrongPass123!");
    await userBPage.getByRole("button", { name: "Create Free Account" }).click();
    await userBPage.waitForURL("**/dashboard");

    const crossStatus = await userBPage.evaluate(async (id) => {
      const res = await fetch(`/api/study-sets/${id}`);
      return res.status;
    }, studySetId);
    expect(crossStatus).toBe(404);
    await userBContext.close();

    expect(consoleErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });
});
