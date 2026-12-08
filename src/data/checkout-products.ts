export const CHECKOUT_PRODUCTS = {
  "sap-learning-hub": { name: "SAP Learning Hub", amount: 10000 },
  "sap-certification": { name: "SAP Certification", amount: 10000 },
  "sap-cloud-appliance-library": { name: "SAP Cloud Appliance Library", amount: 10000 },
  "sap-sql-anywhere": { name: "SAP SQL Anywhere", amount: 10000 },
  "additional-licenses": { name: "Additional licenses", amount: 10000 },
} as const;

export type CheckoutProductId = keyof typeof CHECKOUT_PRODUCTS;

export function checkoutProduct(id: string | undefined) {
  if (id && id in CHECKOUT_PRODUCTS) return { id: id as CheckoutProductId, ...CHECKOUT_PRODUCTS[id as CheckoutProductId] };
  return { id: "sap-learning-hub" as CheckoutProductId, ...CHECKOUT_PRODUCTS["sap-learning-hub"] };
}

export function formatUsd(cents: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}
