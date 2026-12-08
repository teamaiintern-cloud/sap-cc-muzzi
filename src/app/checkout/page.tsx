import type { Metadata } from "next";
import { Suspense } from "react";
import CheckoutForm from "@/components/CheckoutForm";
import { checkoutProduct } from "@/data/checkout-products";
import "./checkout.css";

export const metadata: Metadata = {
  title: "Checkout | SAP",
  description: "Pay for an SAP product by card.",
};

type Props = {
  searchParams: Promise<{ product?: string | string[] }>;
};

export default function CheckoutPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<CheckoutShell />}>
      <CheckoutLoader searchParams={searchParams} />
    </Suspense>
  );
}

function CheckoutShell() {
  return (
    <main className="checkout-page">
      <div className="checkout-card">
        <h1>Checkout</h1>
      </div>
    </main>
  );
}

async function CheckoutLoader({ searchParams }: Props) {
  const params = await searchParams;
  const requested = typeof params.product === "string" ? params.product : undefined;
  const product = checkoutProduct(requested);
  const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || "";

  return (
    <main className="checkout-page">
      <div className="checkout-card">
        <h1>Checkout</h1>
        <CheckoutForm
          productId={product.id}
          productName={product.name}
          amount={product.amount}
          publishableKey={publishableKey}
        />
      </div>
    </main>
  );
}
