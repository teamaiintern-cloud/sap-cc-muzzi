"use client";

import { FormEvent, ReactNode, useMemo, useState } from "react";
import { CardElement, Elements, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe, type Stripe, type StripeCardElementChangeEvent, type StripeElements } from "@stripe/stripe-js";
import { formatUsd, type CheckoutProductId } from "@/data/checkout-products";

type Billing = {
  name: string;
  address: string;
  city: string;
  state: string;
  postal: string;
  country: string;
};

const EMPTY: Billing = { name: "", address: "", city: "", state: "", postal: "", country: "" };

function billingErrors(values: Billing) {
  const errors: string[] = [];
  if (!values.name.trim()) errors.push("Enter the name on the card.");
  if (!values.address.trim()) errors.push("Enter the billing address.");
  if (!values.city.trim()) errors.push("Enter the city.");
  if (!values.postal.trim()) errors.push("Enter the postal code.");
  if (!/^[A-Za-z]{2}$/.test(values.country.trim())) errors.push("Enter the country as a two-letter code.");
  return errors;
}

function luhn(number: string) {
  let sum = 0;
  let alt = false;
  for (let i = number.length - 1; i >= 0; i -= 1) {
    let digit = number.charCodeAt(i) - 48;
    if (alt) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    alt = !alt;
  }
  return sum % 10 === 0;
}

function cardErrors(number: string, expiry: string, cvv: string) {
  const errors: string[] = [];
  const digits = number.replace(/\s+/g, "");
  if (!/^\d{13,19}$/.test(digits) || !luhn(digits)) errors.push("Enter a valid card number.");
  const match = expiry.trim().match(/^(\d{2})\s*\/\s*(\d{2})$/);
  if (!match) {
    errors.push("Enter the expiry as MM/YY.");
  } else {
    const month = Number(match[1]);
    const year = 2000 + Number(match[2]);
    const now = new Date();
    const expired = month < 1 || month > 12 || year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1);
    if (expired) errors.push("Enter an expiry date that has not passed.");
  }
  if (!/^\d{3,4}$/.test(cvv.trim())) errors.push("Enter the CVV.");
  return errors;
}

function Shell({
  productName,
  amount,
  errors,
  success,
  children,
}: {
  productName: string;
  amount: number;
  errors: string[];
  success: string;
  children: ReactNode;
}) {
  if (success) {
    return <p className="checkout-message checkout-message-success" role="status">{success}</p>;
  }
  return (
    <>
      <p className="checkout-product">
        {productName}
        <br />
        Amount due {formatUsd(amount)}
      </p>
      {errors.length > 0 && (
        <div className="checkout-message checkout-message-error" role="alert">
          {errors.map((error) => (
            <div key={error}>{error}</div>
          ))}
        </div>
      )}
      {children}
    </>
  );
}

function BillingFields({ values, set }: { values: Billing; set: (key: keyof Billing, value: string) => void }) {
  return (
    <>
      <div className="checkout-field">
        <label htmlFor="checkout-name">Name on card</label>
        <input id="checkout-name" autoComplete="cc-name" value={values.name} onChange={(event) => set("name", event.target.value)} />
      </div>
      <h2>Billing details</h2>
      <div className="checkout-field">
        <label htmlFor="checkout-address">Address</label>
        <input id="checkout-address" autoComplete="billing address-line1" value={values.address} onChange={(event) => set("address", event.target.value)} />
      </div>
      <div className="checkout-grid">
        <div className="checkout-field">
          <label htmlFor="checkout-city">City</label>
          <input id="checkout-city" autoComplete="billing address-level2" value={values.city} onChange={(event) => set("city", event.target.value)} />
        </div>
        <div className="checkout-field">
          <label htmlFor="checkout-state">State</label>
          <input id="checkout-state" autoComplete="billing address-level1" value={values.state} onChange={(event) => set("state", event.target.value)} />
        </div>
        <div className="checkout-field">
          <label htmlFor="checkout-postal">Postal code</label>
          <input id="checkout-postal" autoComplete="billing postal-code" value={values.postal} onChange={(event) => set("postal", event.target.value)} />
        </div>
        <div className="checkout-field">
          <label htmlFor="checkout-country">Country</label>
          <input id="checkout-country" autoComplete="billing country" placeholder="US" maxLength={2} value={values.country} onChange={(event) => set("country", event.target.value)} />
        </div>
      </div>
    </>
  );
}

function ManualCardForm({
  productId,
  productName,
  amount,
}: {
  productId: CheckoutProductId;
  productName: string;
  amount: number;
}) {
  const [values, setValues] = useState<Billing>(EMPTY);
  const [cardNumber, setCardNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvv, setCvv] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [success, setSuccess] = useState("");

  function set(key: keyof Billing, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSuccess("");
    const next = [...billingErrors(values), ...cardErrors(cardNumber, expiry, cvv)];
    if (next.length) {
      setErrors(next);
      return;
    }
    setCardNumber("");
    setExpiry("");
    setCvv("");
    setErrors(["Payment could not be completed. Stripe is not configured for this site."]);
    void productId;
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <Shell productName={productName} amount={amount} errors={errors} success={success}>
        <div className="checkout-grid">
          <div className="checkout-field checkout-field-wide">
            <label htmlFor="checkout-number">Card number</label>
            <input id="checkout-number" inputMode="numeric" autoComplete="cc-number" value={cardNumber} onChange={(event) => setCardNumber(event.target.value)} />
          </div>
          <div className="checkout-field">
            <label htmlFor="checkout-expiry">Expiry</label>
            <input id="checkout-expiry" autoComplete="cc-exp" placeholder="MM/YY" value={expiry} onChange={(event) => setExpiry(event.target.value)} />
          </div>
          <div className="checkout-field">
            <label htmlFor="checkout-cvv">CVV</label>
            <input id="checkout-cvv" inputMode="numeric" autoComplete="cc-csc" value={cvv} onChange={(event) => setCvv(event.target.value)} />
          </div>
        </div>
        <BillingFields values={values} set={set} />
        <button className="checkout-submit" type="submit">{`Pay ${formatUsd(amount)}`}</button>
      </Shell>
    </form>
  );
}

function StripeCardForm({
  productId,
  productName,
  amount,
  stripe,
  elements,
}: {
  productId: CheckoutProductId;
  productName: string;
  amount: number;
  stripe: Stripe | null;
  elements: StripeElements | null;
}) {
  const [values, setValues] = useState<Billing>(EMPTY);
  const [cardComplete, setCardComplete] = useState(false);
  const [cardMessage, setCardMessage] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [success, setSuccess] = useState("");
  const [pending, setPending] = useState(false);

  function set(key: keyof Billing, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSuccess("");
    const next = billingErrors(values);
    if (!cardComplete) next.push(cardMessage || "Enter a valid card number, expiry, and CVV.");
    setErrors(next);
    if (next.length || !stripe || !elements) return;

    setPending(true);
    try {
      const response = await fetch("/api/checkout/payment-intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product: productId }),
      });
      const payload = (await response.json()) as { clientSecret?: string; error?: string };
      if (!response.ok || !payload.clientSecret) {
        setErrors([payload.error || "Payment could not be started."]);
        return;
      }
      const card = elements.getElement(CardElement);
      if (!card) {
        setErrors(["Enter a valid card number, expiry, and CVV."]);
        return;
      }
      const result = await stripe.confirmCardPayment(payload.clientSecret, {
        payment_method: {
          card,
          billing_details: {
            name: values.name.trim(),
            address: {
              line1: values.address.trim(),
              city: values.city.trim(),
              state: values.state.trim(),
              postal_code: values.postal.trim(),
              country: values.country.trim().toUpperCase(),
            },
          },
        },
      });
      if (result.error) {
        setErrors([result.error.message || "Payment was declined."]);
        return;
      }
      if (result.paymentIntent?.status === "succeeded") {
        setSuccess(`Payment received. Your order for ${productName} is confirmed.`);
        setErrors([]);
      } else {
        setErrors(["Payment could not be completed."]);
      }
    } catch {
      setErrors(["Payment could not be completed."]);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <Shell productName={productName} amount={amount} errors={errors} success={success}>
        <div className="checkout-field">
          <label htmlFor="checkout-card">Card number, expiry, and CVV</label>
          <div className="checkout-card-box" id="checkout-card">
            <CardElement
              options={{ hidePostalCode: true, style: { base: { fontSize: "16px", color: "#1d2d3e" } } }}
              onChange={(event: StripeCardElementChangeEvent) => {
                setCardComplete(event.complete);
                setCardMessage(event.error?.message || "");
              }}
            />
          </div>
        </div>
        <BillingFields values={values} set={set} />
        <button className="checkout-submit" type="submit" disabled={pending}>
          {pending ? "Processing…" : `Pay ${formatUsd(amount)}`}
        </button>
      </Shell>
    </form>
  );
}

function StripeCheckout(props: {
  productId: CheckoutProductId;
  productName: string;
  amount: number;
}) {
  const stripe = useStripe();
  const elements = useElements();
  return <StripeCardForm {...props} stripe={stripe} elements={elements} />;
}

export default function CheckoutForm(props: {
  productId: CheckoutProductId;
  productName: string;
  amount: number;
  publishableKey: string;
}) {
  const stripePromise = useMemo(
    () => (props.publishableKey ? loadStripe(props.publishableKey) : null),
    [props.publishableKey],
  );
  if (!stripePromise) {
    return <ManualCardForm productId={props.productId} productName={props.productName} amount={props.amount} />;
  }
  return (
    <Elements stripe={stripePromise}>
      <StripeCheckout productId={props.productId} productName={props.productName} amount={props.amount} />
    </Elements>
  );
}
