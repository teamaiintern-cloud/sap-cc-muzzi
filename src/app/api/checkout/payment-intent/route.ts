import { checkoutProduct } from "@/data/checkout-products";

export async function POST(request: Request) {
  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret) {
    return Response.json(
      { error: "Payment could not be completed. Stripe is not configured for this site." },
      { status: 503 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Enter the checkout details and try again." }, { status: 400 });
  }

  if ("number" in body || "card" in body || "cvc" in body || "cvv" in body || "expiry" in body) {
    return Response.json(
      { error: "Card details must be entered in the secure card field." },
      { status: 400 },
    );
  }

  const product = checkoutProduct(typeof body.product === "string" ? body.product : undefined);
  const params = new URLSearchParams();
  params.set("amount", String(product.amount));
  params.set("currency", "usd");
  params.set("payment_method_types[]", "card");
  params.set("description", product.name);
  params.set("metadata[product]", product.name);

  const stripeResponse = await fetch("https://api.stripe.com/v1/payment_intents", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params,
  });
  const payload = (await stripeResponse.json()) as {
    client_secret?: string;
    error?: { message?: string };
  };
  if (!stripeResponse.ok || !payload.client_secret) {
    return Response.json(
      { error: payload.error?.message || "Payment could not be started." },
      { status: 402 },
    );
  }
  return Response.json({ clientSecret: payload.client_secret });
}
