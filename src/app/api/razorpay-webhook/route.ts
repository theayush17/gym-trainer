import { NextResponse } from "next/server";
import crypto from "crypto";
import { firebaseAdminDb } from "@/lib/firebaseAdmin";
import { addSubscriptionDuration } from "@/lib/auth";
import { PLANS } from "@/lib/plans";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = req.headers.get("x-razorpay-signature") || "";

    if (webhookSecret) {
      const expected = crypto
        .createHmac("sha256", webhookSecret)
        .update(rawBody)
        .digest("hex");
      if (expected !== signature) {
        return NextResponse.json({ error: "Invalid webhook signature" }, { status: 400 });
      }
    }

    const event = JSON.parse(rawBody) as {
      event?: string;
      payload?: {
        subscription?: {
          entity?: {
            id?: string;
            notes?: { userId?: string; planId?: string };
          };
        };
        payment?: {
          entity?: {
            id?: string;
            amount?: number;
          };
        };
      };
    };

    const subEntity = event.payload?.subscription?.entity;
    const userId = subEntity?.notes?.userId;
    const planId = subEntity?.notes?.planId;
    const subId = subEntity?.id;

    if (!userId || !subId) {
      return NextResponse.json({ received: true });
    }

    const userRef = firebaseAdminDb.collection("users").doc(userId);
    const userSnap = await userRef.get();
    const userData = userSnap.data();

    if (event.event === "subscription.charged") {
      const plan = PLANS.find((p) => p.id === planId);
      const now = new Date();
      const nextExpiry = addSubscriptionDuration(now).toISOString();

      await userRef.set(
        {
          subscription: {
            ...(userData?.subscription || {}),
            planId: plan?.id || userData?.subscription?.planId,
            planLevel: plan?.level || userData?.subscription?.planLevel || 1,
            status: "active",
            expiry: nextExpiry,
            autoPay: true,
            razorpaySubscriptionId: subId,
            autopayStatus: "active",
          },
          updatedAt: now.toISOString(),
        },
        { merge: true }
      );

      await firebaseAdminDb.collection("transactions").add({
        userId,
        planId: plan?.id || planId || "autopay",
        amount:
          plan?.numericPrice ||
          Math.round((event.payload?.payment?.entity?.amount || 0) / 100),
        paymentId: event.payload?.payment?.entity?.id || "",
        subscriptionId: subId,
        autoPay: true,
        status: "success",
        createdAt: now.toISOString(),
      });
    } else if (
      event.event === "subscription.cancelled" ||
      event.event === "subscription.halted"
    ) {
      await userRef.set(
        {
          subscription: {
            ...(userData?.subscription || {}),
            autoPay: false,
            autopayStatus:
              event.event === "subscription.halted" ? "halted" : "cancelled",
          },
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("[RazorpayWebhook] ERROR:", err);
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
