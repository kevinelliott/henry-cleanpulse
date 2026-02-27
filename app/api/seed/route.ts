import { supabaseAdmin } from "@/lib/supabase";
import { NextResponse } from "next/server";

export async function POST(req: Request) {
  const { business_id } = await req.json();
  if (!business_id) return NextResponse.json({ error: "Missing business_id" }, { status: 400 });

  // Clear existing data
  await supabaseAdmin.from("interactions").delete().eq("business_id", business_id);
  await supabaseAdmin.from("bookings").delete().eq("business_id", business_id);
  await supabaseAdmin.from("clients").delete().eq("business_id", business_id);
  await supabaseAdmin.from("cleaners").delete().eq("business_id", business_id);

  // Cleaners
  const cleanerData = [
    { business_id, name: "Maria Garcia", email: "maria@clean.co", phone: "555-0101", hourly_rate: 28 },
    { business_id, name: "Jake Thompson", email: "jake@clean.co", phone: "555-0102", hourly_rate: 25 },
    { business_id, name: "Priya Patel", email: "priya@clean.co", phone: "555-0103", hourly_rate: 30 },
    { business_id, name: "Alex Kim", email: "alex@clean.co", phone: "555-0104", hourly_rate: 22 },
  ];
  const { data: cleaners } = await supabaseAdmin.from("cleaners").insert(cleanerData).select();

  // Clients - mix of healthy, at-risk, churned
  const clientData = [
    { business_id, name: "The Johnson Family", email: "johnson@mail.com", phone: "555-1001", address: "123 Oak St", home_sqft: 2200, bedrooms: 4, bathrooms: 2.5, frequency: "weekly", rate: 180, status: "active" },
    { business_id, name: "Sarah Mitchell", email: "sarah.m@mail.com", phone: "555-1002", address: "456 Pine Ave", home_sqft: 1400, bedrooms: 3, bathrooms: 2, frequency: "biweekly", rate: 140, status: "active" },
    { business_id, name: "Dr. Robert Chen", email: "rchen@mail.com", phone: "555-1003", address: "789 Elm Dr", home_sqft: 3200, bedrooms: 5, bathrooms: 3.5, frequency: "weekly", rate: 250, status: "active" },
    { business_id, name: "Emily Watson", email: "ewatson@mail.com", phone: "555-1004", address: "321 Maple Ct", home_sqft: 1800, bedrooms: 3, bathrooms: 2, frequency: "biweekly", rate: 155, status: "active" },
    { business_id, name: "The Rodriguezes", email: "rodriguez@mail.com", phone: "555-1005", address: "654 Cedar Ln", home_sqft: 2600, bedrooms: 4, bathrooms: 3, frequency: "biweekly", rate: 195, status: "active" },
    { business_id, name: "Mike & Lisa Park", email: "parks@mail.com", phone: "555-1006", address: "987 Birch Rd", home_sqft: 1200, bedrooms: 2, bathrooms: 1.5, frequency: "monthly", rate: 120, status: "at-risk" },
    { business_id, name: "Nancy O'Brien", email: "nobrien@mail.com", phone: "555-1007", address: "147 Walnut St", home_sqft: 1600, bedrooms: 3, bathrooms: 2, frequency: "biweekly", rate: 145, status: "at-risk" },
    { business_id, name: "James & Carol White", email: "whites@mail.com", phone: "555-1008", address: "258 Spruce Ave", home_sqft: 2000, bedrooms: 3, bathrooms: 2.5, frequency: "monthly", rate: 165, status: "paused" },
    { business_id, name: "Amanda Foster", email: "afoster@mail.com", phone: "555-1009", address: "369 Ash Ct", home_sqft: 900, bedrooms: 1, bathrooms: 1, frequency: "monthly", rate: 95, status: "churned" },
    { business_id, name: "David & Jen Brooks", email: "brooks@mail.com", phone: "555-1010", address: "741 Poplar Dr", home_sqft: 2400, bedrooms: 4, bathrooms: 3, frequency: "biweekly", rate: 185, status: "churned" },
    { business_id, name: "Tom Henderson", email: "thenderson@mail.com", phone: "555-1011", address: "852 Willow Ln", home_sqft: 1500, bedrooms: 2, bathrooms: 2, frequency: "weekly", rate: 135, status: "active" },
    { business_id, name: "Linda Martinez", email: "lmartinez@mail.com", phone: "555-1012", address: "963 Hickory Rd", home_sqft: 1900, bedrooms: 3, bathrooms: 2, frequency: "biweekly", rate: 160, status: "active" },
  ];
  const { data: clients } = await supabaseAdmin.from("clients").insert(clientData).select();

  if (!cleaners || !clients) return NextResponse.json({ error: "Failed to seed" }, { status: 500 });

  // Generate bookings over last 6 months
  const bookingRows: Array<Record<string, unknown>> = [];
  const now = new Date();

  for (const client of clients) {
    const freqDays = client.frequency === "weekly" ? 7 : client.frequency === "biweekly" ? 14 : client.frequency === "monthly" ? 30 : 0;
    if (freqDays === 0) continue;

    const numBookings = client.status === "churned" ? 6 : client.status === "paused" ? 8 : client.status === "at-risk" ? 10 : 14;
    const cleaner = cleaners[Math.floor(Math.random() * cleaners.length)];

    for (let i = 0; i < numBookings; i++) {
      const daysAgo = i * freqDays + (client.status === "churned" ? 90 : client.status === "paused" ? 45 : 0);
      const date = new Date(now.getTime() - daysAgo * 86400000);

      let status = "completed";
      let rating: number | null = null;
      let cancellationReason: string | null = null;

      // At-risk and churned clients have more cancellations and lower ratings
      if (client.status === "at-risk" && Math.random() < 0.25) {
        status = "cancelled";
        cancellationReason = ["too busy", "scheduling conflict", "not satisfied", "found another service"][Math.floor(Math.random() * 4)];
      } else if (client.status === "churned" && Math.random() < 0.35) {
        status = Math.random() < 0.5 ? "cancelled" : "no-show";
        cancellationReason = "not satisfied";
      }

      if (status === "completed") {
        if (client.status === "active") {
          rating = Math.random() < 0.7 ? 5 : Math.random() < 0.5 ? 4 : 3;
        } else if (client.status === "at-risk") {
          rating = Math.random() < 0.3 ? 4 : Math.random() < 0.5 ? 3 : 2;
        } else {
          rating = Math.random() < 0.2 ? 3 : 2;
        }
      }

      bookingRows.push({
        business_id,
        client_id: client.id,
        cleaner_id: cleaner.id,
        scheduled_date: date.toISOString().split("T")[0],
        duration_hours: client.home_sqft > 2000 ? 3.5 : client.home_sqft > 1500 ? 2.5 : 2,
        amount: client.rate,
        status,
        rating: Math.random() < 0.6 ? rating : null,
        cancellation_reason: cancellationReason,
      });
    }
  }

  await supabaseAdmin.from("bookings").insert(bookingRows);

  // Interactions
  const interactionRows = [
    { business_id, client_id: clients[5].id, type: "complaint", note: "Said the kitchen wasn't cleaned properly last time" },
    { business_id, client_id: clients[5].id, type: "complaint", note: "Cleaner arrived 30 minutes late" },
    { business_id, client_id: clients[6].id, type: "complaint", note: "Bathroom mirrors had streaks" },
    { business_id, client_id: clients[6].id, type: "reschedule", note: "Rescheduled twice this month" },
    { business_id, client_id: clients[7].id, type: "cancellation", note: "Wants to pause service - budget concerns" },
    { business_id, client_id: clients[8].id, type: "cancellation", note: "Moving to a different service" },
    { business_id, client_id: clients[9].id, type: "complaint", note: "Multiple issues with cleaning quality" },
    { business_id, client_id: clients[9].id, type: "cancellation", note: "Cancelled - switched to competitor" },
    { business_id, client_id: clients[0].id, type: "compliment", note: "Love Maria! House always looks amazing" },
    { business_id, client_id: clients[2].id, type: "compliment", note: "Best cleaning service we've ever had" },
    { business_id, client_id: clients[3].id, type: "request", note: "Can we add fridge cleaning every other visit?" },
  ];

  await supabaseAdmin.from("interactions").insert(interactionRows);

  return NextResponse.json({ ok: true, clients: clients.length, cleaners: cleaners.length, bookings: bookingRows.length });
}
