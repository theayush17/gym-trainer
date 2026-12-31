import { NextResponse } from "next/server";
import Razorpay from "razorpay";
import { PLANS } from "@/lib/plans";

export async function POST(req: Request) {
  const requestId = Math.random().toString(36).substring(7);

  try {
    const { planId, userId } = await req.json();
    const plan = PLANS.find((p) => p.id === planId);

    if (!plan) {
      return NextResponse.json({ error: "Invalid plan selected" }, { status: 400 });
    }

    if (!process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
      throw new Error("Razorpay configuration missing");
    }

    const razorpay = new Razorpay({
      key_id: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });

    const amountPaise = Math.round(plan.numericPrice * 100);
    const envPlanKey = `RAZORPAY_PLAN_ID_${plan.id.toUpperCase()}`;
    let razorpayPlanId = process.env[envPlanKey];

    if (!razorpayPlanId) {
      const existingPlans = await razorpay.plans.all({ count: 50 });
      const matched = existingPlans.items?.find(
        (item) =>
          item.period === "monthly" &&
          item.interval === 1 &&
          item.item?.amount &&
          Number(item.item.amount) === amountPaise &&
          (item.item?.name === `Eco Gym ${plan.name}` ||
            item.item?.name === `Gym Trainer ${plan.name}`)
      );

      if (matched?.id) {
        razorpayPlanId = matched.id;
      } else {
        const createdPlan = await razorpay.plans.create({
          period: "monthly",
          interval: 1,
          item: {
            name: `Eco Gym ${plan.name}`,
            amount: amountPaise,
            currency: "INR",
            description: plan.description,
          },
        });
        razorpayPlanId = createdPlan.id;
      }
    }

    const subscription = await razorpay.subscriptions.create({
      plan_id: razorpayPlanId,
      customer_notify: 1,
      total_count: 12,
      notes: {
        planId: plan.id,
        userId: userId || "anonymous",
        requestId,
      },
    });

    return NextResponse.json({
      subscription_id: subscription.id,
      amount: amountPaise,
      currency: "INR",
    });
  } catch (error) {
    console.error(`[CreateSubscription] [${requestId}] ERROR:`, error);
    return NextResponse.json(
      {
        error: "Failed to initialize Razorpay AutoPay subscription",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
