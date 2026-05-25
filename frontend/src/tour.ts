import { driver, type DriveStep } from "driver.js";
import "driver.js/dist/driver.css";

export const TOUR_KEY = "iprocure_tour_done";

// A short spotlight tour of the main UI. Targets elements tagged with
// data-tour="…"; steps whose element is missing simply show centered.
export function runTour(onDone: () => void): void {
  const steps: DriveStep[] = [
    {
      popover: {
        title: "Welcome to iProcure 👋",
        description:
          "A 30-second tour of how to research any website with grounded, cited AI chat.",
      },
    },
    {
      element: '[data-tour="composer"]',
      popover: {
        title: "Ask anything",
        description:
          "Type a question here. Answers are grounded strictly in ingested website content — with citations and no hallucinations.",
        side: "top",
        align: "center",
      },
    },
    {
      element: '[data-tour="scope"]',
      popover: {
        title: "Choose what to search",
        description:
          "Scope a question to all documents, a single website, or a group of sites.",
        side: "top",
        align: "start",
      },
    },
    {
      element: '[data-tour="new-chat"]',
      popover: {
        title: "New chat",
        description: "Start a fresh conversation anytime.",
        side: "right",
        align: "start",
      },
    },
    {
      element: '[data-tour="history"]',
      popover: {
        title: "Your history",
        description:
          "Past chats are saved here when you're signed in. Hover to rename or delete them.",
        side: "right",
        align: "start",
      },
    },
    {
      element: '[data-tour="workspace"]',
      popover: {
        title: "Your workspace",
        description:
          "Ingest new websites, browse your Documents, and build Groups to chat across many sites at once.",
        side: "right",
        align: "start",
      },
    },
    {
      element: '[data-tour="account"]',
      popover: {
        title: "Sign in to do more",
        description:
          "Create an account to ingest websites and keep your chat history. Without one you can still ask about existing sites.",
        side: "top",
        align: "start",
      },
    },
    {
      popover: {
        title: "You're all set 🚀",
        description:
          "Tip: open the Ingest tab and try Discover to find websites to research.",
      },
    },
  ];

  const d = driver({
    showProgress: true,
    allowClose: true,
    nextBtnText: "Next",
    prevBtnText: "Back",
    doneBtnText: "Done",
    overlayColor: "#0f172a",
    onDestroyed: onDone,
    steps,
  });
  d.drive();
}
