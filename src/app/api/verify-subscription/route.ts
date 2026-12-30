import { NextResponse } from "next/server";
import crypto from "crypto";
import { firebaseAdminDb } from "@/lib/firebaseAdmin";
import { buildSubscriptionUpdate } from "@/lib/auth";
import { PLANS } from "@/lib/plans";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const {
      razorpay_subscription_id,
      razorpay_payment_id,
      razorpay_signature,
      userId,
      planId,
    } = await req.json();

    if (
      !razorpay_subscription_id ||
      !razorpay_payment_id ||
      !razorpay_signature ||
      !userId ||
      !planId
    ) {
      return NextResponse.json({ success: false, error: "Missing payload" }, { status: 400 });
    }

    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret) {
      throw new Error("Server configuration error");
    }

    const hmac = crypto.createHmac("sha256", secret);
    hmac.update(`${razorpay_payment_id}|${razorpay_subscription_id}`);
    const expected = hmac.digest("hex");

    if (expected !== razorpay_signature) {
      return NextResponse.json({ success: false, error: "Invalid signature" }, { status: 400 });
    }

    const userRef = firebaseAdminDb.collection("users").doc(userId);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
      await userRef.set(
        {
          uid: userId,
          role: "user",
          createdAt: new Date().toISOString(),
        },
        { merge: true }
      );
    }

    const userData = userSnap.data();
    const plan = PLANS.find((p) => p.id === planId);
    if (!plan) {
      return NextResponse.json({ success: false, error: "Invalid plan" }, { status: 400 });
    }

    const baseSub = buildSubscriptionUpdate({
      currentSubscription: userData?.subscription,
      planId: plan.id,
      planLevel: plan.level,
    });

    const updatedSubscription = {
      ...baseSub,
      autoPay: true,
      razorpaySubscriptionId: razorpay_subscription_id,
      autopayStatus: "active",
    };

    const batch = firebaseAdminDb.batch();
    batch.set(
      userRef,
      {
        subscription: updatedSubscription,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    const transactionRef = firebaseAdminDb.collection("transactions").doc();
    batch.set(transactionRef, {
      userId,
      planId,
      amount: plan.numericPrice,
      paymentId: razorpay_payment_id,
      subscriptionId: razorpay_subscription_id,
      autoPay: true,
      status: "success",
      createdAt: new Date().toISOString(),
    });

    await batch.commit();
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[VerifySubscription] ERROR:", err);
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Internal error",
      },
      { status: 500 }
    );
  }
}
