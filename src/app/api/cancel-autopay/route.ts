import { NextResponse } from "next/server";
import Razorpay from "razorpay";
import { firebaseAdminDb } from "@/lib/firebaseAdmin";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const { userId, subscriptionId } = await req.json();

    if (!userId || !subscriptionId) {
      return NextResponse.json(
        { success: false, error: "Missing userId or subscriptionId" },
        { status: 400 }
      );
    }

    if (!process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
      throw new Error("Razorpay configuration missing");
    }

    const razorpay = new Razorpay({
      key_id: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });

    // Cancel at cycle end so member keeps their already-paid 30-day cycle
    await razorpay.subscriptions.cancel(subscriptionId, true);

    const userRef = firebaseAdminDb.collection("users").doc(userId);
    const snap = await userRef.get();
    const existingSub = snap.data()?.subscription || {};

    await userRef.set(
      {
        subscription: {
          ...existingSub,
          autoPay: false,
          autopayStatus: "cancelled",
        },
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[CancelAutopay] ERROR:", err);
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to cancel AutoPay",
      },
      { status: 500 }
    );
  }
}
