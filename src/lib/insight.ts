import "server-only";
import { db, type Identity, type Member } from "./db";
import { decide } from "./sarvam";

export type Insight = {
  concern: number; // probability (0–1) that the sender may need help or a call soon
  topic: string; // health | emergency | lonely | celebration | travel | everyday
  urgency: number; // expected level, 0 = not urgent … 3 = call right now
};

export const CONCERN_THRESHOLD = 0.6;

/**
 * Sarvam Prism reads each new message and gives calibrated probabilities for
 * "does this person need someone to check on them?", the topic, and how urgent
 * a call is. The family sees a gentle "may need you" alert, and the call nudge
 * puts that person first.
 */
export async function analyseMessage(id: Identity, messageId: string, sender: Member, englishText: string) {
  try {
    const state = `Family voice-note app. Message from ${sender.name}${sender.relation ? ` (${sender.relation})` : ""} to the family:\n"${englishText}"`;
    const a = await decide(state, {
      concern: {
        type: "noul",
        instructions:
          "Does this message suggest the sender may need help, care or a phone call soon: illness, pain, a fall or injury, an emergency, feeling lonely or sad, or a request for help?",
      },
      topic: {
        type: "choice",
        instructions: "What is this message mainly about?",
        criteria: {
          health: "Health, pain, medicine or a doctor",
          emergency: "An accident, danger or urgent problem",
          lonely: "Feeling lonely, sad or missing family",
          celebration: "Good news, a festival or a celebration",
          travel: "Travel or visiting plans",
          everyday: "Everyday chat or greetings",
        },
      },
      urgency: {
        type: "score",
        instructions: "How soon should someone in the family call the sender?",
        criteria: ["No need to call", "Sometime this week", "Today", "Right now"],
      },
    });
    const insight: Insight = {
      concern: a.concern?.type === "noul" ? Number(a.concern.noul.toFixed(3)) : 0,
      topic: a.topic?.type === "choice" ? a.topic.choice : "everyday",
      urgency: a.urgency?.type === "score" ? Number(a.urgency.score.toFixed(2)) : 0,
    };
    await db.setInsight(id, messageId, insight);
    return insight;
  } catch (e) {
    // A missing insight must never block a family message.
    console.error("Prism insight failed:", String(e).slice(0, 300));
    return null;
  }
}
