"use client";
import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/lib/supabase";

// Types
interface Business { id: string; name: string; }
interface Client { id: string; business_id: string; name: string; email: string; phone: string; address: string; home_sqft: number; bedrooms: number; bathrooms: number; frequency: string; rate: number; notes: string; status: string; created_at: string; }
interface Cleaner { id: string; business_id: string; name: string; email: string; phone: string; hourly_rate: number; }
interface Booking { id: string; business_id: string; client_id: string; cleaner_id: string; scheduled_date: string; duration_hours: number; amount: number; status: string; rating: number; feedback: string; cancellation_reason: string; created_at: string; }
interface Interaction { id: string; business_id: string; client_id: string; type: string; note: string; created_at: string; }

// Health score calculation
function calcHealthScore(client: Client, bookings: Booking[], interactions: Interaction[]): { score: number; grade: string; color: string; factors: string[] } {
  let score = 100;
  const factors: string[] = [];
  const clientBookings = bookings.filter(b => b.client_id === client.id).sort((a, b) => new Date(b.scheduled_date).getTime() - new Date(a.scheduled_date).getTime());
  const clientInteractions = interactions.filter(i => i.client_id === client.id);

  // Factor 1: Recency — when was last completed booking?
  const lastCompleted = clientBookings.find(b => b.status === "completed");
  if (lastCompleted) {
    const daysSince = Math.floor((Date.now() - new Date(lastCompleted.scheduled_date).getTime()) / 86400000);
    if (daysSince > 60) { score -= 30; factors.push(`No visit in ${daysSince} days`); }
    else if (daysSince > 30) { score -= 15; factors.push(`Last visit ${daysSince} days ago`); }
  } else { score -= 20; factors.push("No completed visits"); }

  // Factor 2: Cancellation rate
  const totalBookings = clientBookings.length;
  const cancelled = clientBookings.filter(b => b.status === "cancelled" || b.status === "no-show").length;
  if (totalBookings > 0) {
    const cancelRate = cancelled / totalBookings;
    if (cancelRate > 0.3) { score -= 25; factors.push(`${Math.round(cancelRate * 100)}% cancellation rate`); }
    else if (cancelRate > 0.15) { score -= 10; factors.push(`${Math.round(cancelRate * 100)}% cancellation rate`); }
  }

  // Factor 3: Recent complaints
  const recentComplaints = clientInteractions.filter(i => i.type === "complaint" && new Date(i.created_at).getTime() > Date.now() - 90 * 86400000);
  if (recentComplaints.length >= 2) { score -= 25; factors.push(`${recentComplaints.length} recent complaints`); }
  else if (recentComplaints.length === 1) { score -= 10; factors.push("1 recent complaint"); }

  // Factor 4: Rating trend
  const ratedBookings = clientBookings.filter(b => b.rating).slice(0, 5);
  if (ratedBookings.length >= 2) {
    const avgRating = ratedBookings.reduce((s, b) => s + b.rating, 0) / ratedBookings.length;
    if (avgRating < 3) { score -= 20; factors.push(`Avg rating: ${avgRating.toFixed(1)}/5`); }
    else if (avgRating < 4) { score -= 10; factors.push(`Avg rating: ${avgRating.toFixed(1)}/5`); }
  }

  // Factor 5: Frequency changes (downgrade = bad sign)
  if (client.frequency === "monthly" && clientBookings.length > 4) {
    const oldBookings = clientBookings.slice(-4);
    const gaps = [];
    for (let i = 0; i < oldBookings.length - 1; i++) {
      gaps.push((new Date(oldBookings[i].scheduled_date).getTime() - new Date(oldBookings[i+1].scheduled_date).getTime()) / 86400000);
    }
    const avgGap = gaps.reduce((s, g) => s + g, 0) / gaps.length;
    if (avgGap < 20) { score -= 10; factors.push("Frequency appears downgraded"); }
  }

  score = Math.max(0, Math.min(100, score));
  const grade = score >= 80 ? "A" : score >= 60 ? "B" : score >= 40 ? "C" : score >= 20 ? "D" : "F";
  const color = score >= 80 ? "text-emerald-400" : score >= 60 ? "text-blue-400" : score >= 40 ? "text-yellow-400" : score >= 20 ? "text-orange-400" : "text-red-400";

  if (factors.length === 0) factors.push("Looking healthy!");
  return { score, grade, color, factors };
}

// Churn prediction
function predictChurn(client: Client, bookings: Booking[], interactions: Interaction[]): { risk: string; probability: number; color: string; reasons: string[] } {
  const health = calcHealthScore(client, bookings, interactions);
  let prob = 100 - health.score;

  // Boost probability if status already at-risk or paused
  if (client.status === "paused") prob = Math.min(95, prob + 20);

  const risk = prob >= 70 ? "HIGH" : prob >= 40 ? "MEDIUM" : "LOW";
  const color = prob >= 70 ? "text-red-400" : prob >= 40 ? "text-yellow-400" : "text-emerald-400";

  return { risk, probability: prob, color, reasons: health.factors };
}

// Revenue intelligence
function calcRevenue(clients: Client[], bookings: Booking[]) {
  const completed = bookings.filter(b => b.status === "completed");
  const totalRevenue = completed.reduce((s, b) => s + (b.amount || 0), 0);
  const monthlyActive = clients.filter(c => c.status === "active").length;

  // Monthly recurring revenue estimate
  const activeClients = clients.filter(c => c.status === "active");
  let mrr = 0;
  activeClients.forEach(c => {
    const freq = c.frequency === "weekly" ? 4 : c.frequency === "biweekly" ? 2 : c.frequency === "monthly" ? 1 : 0;
    mrr += (c.rate || 0) * freq;
  });

  // Revenue at risk (from at-risk + paused clients)
  const atRisk = clients.filter(c => c.status === "at-risk" || c.status === "paused");
  let revenueAtRisk = 0;
  atRisk.forEach(c => {
    const freq = c.frequency === "weekly" ? 4 : c.frequency === "biweekly" ? 2 : c.frequency === "monthly" ? 1 : 0;
    revenueAtRisk += (c.rate || 0) * freq;
  });

  // Lost revenue (churned)
  const churned = clients.filter(c => c.status === "churned");
  let lostRevenue = 0;
  churned.forEach(c => {
    const freq = c.frequency === "weekly" ? 4 : c.frequency === "biweekly" ? 2 : c.frequency === "monthly" ? 1 : 0;
    lostRevenue += (c.rate || 0) * freq;
  });

  return { totalRevenue, mrr, revenueAtRisk, lostRevenue, monthlyActive, churnedCount: churned.length };
}

// Cleaner performance
function calcCleanerPerformance(cleaner: Cleaner, bookings: Booking[], clients: Client[]) {
  const cleanerBookings = bookings.filter(b => b.cleaner_id === cleaner.id);
  const completed = cleanerBookings.filter(b => b.status === "completed");
  const rated = completed.filter(b => b.rating);
  const avgRating = rated.length > 0 ? rated.reduce((s, b) => s + b.rating, 0) / rated.length : 0;

  // Client retention: unique clients who came back
  const clientIds = [...new Set(completed.map(b => b.client_id))];
  const returnClients = clientIds.filter(cid => completed.filter(b => b.client_id === cid).length > 1).length;
  const retentionRate = clientIds.length > 0 ? (returnClients / clientIds.length) * 100 : 0;

  const cancelRate = cleanerBookings.length > 0 ? cleanerBookings.filter(b => b.status === "cancelled").length / cleanerBookings.length * 100 : 0;
  const totalRevenue = completed.reduce((s, b) => s + (b.amount || 0), 0);

  return { totalJobs: completed.length, avgRating, retentionRate, cancelRate, totalRevenue, uniqueClients: clientIds.length };
}

// Optimal pricing
function calcOptimalPricing(clients: Client[], bookings: Booking[]) {
  const brackets: Record<string, { clients: number; avgRate: number; completions: number; cancellations: number }> = {};
  const sqftRanges = [
    { label: "<1000 sqft", min: 0, max: 1000 },
    { label: "1000-1500 sqft", min: 1000, max: 1500 },
    { label: "1500-2000 sqft", min: 1500, max: 2000 },
    { label: "2000-2500 sqft", min: 2000, max: 2500 },
    { label: "2500+ sqft", min: 2500, max: 999999 },
  ];

  sqftRanges.forEach(range => {
    const rangeClients = clients.filter(c => c.home_sqft >= range.min && c.home_sqft < range.max);
    const rates = rangeClients.map(c => c.rate || 0).filter(r => r > 0);
    const avgRate = rates.length > 0 ? rates.reduce((s, r) => s + r, 0) / rates.length : 0;

    let completions = 0, cancellations = 0;
    rangeClients.forEach(c => {
      const cb = bookings.filter(b => b.client_id === c.id);
      completions += cb.filter(b => b.status === "completed").length;
      cancellations += cb.filter(b => b.status === "cancelled").length;
    });

    brackets[range.label] = { clients: rangeClients.length, avgRate, completions, cancellations };
  });

  // By frequency
  const freqStats: Record<string, { clients: number; avgRate: number }> = {};
  ["weekly", "biweekly", "monthly", "one-time"].forEach(freq => {
    const fc = clients.filter(c => c.frequency === freq);
    const rates = fc.map(c => c.rate || 0).filter(r => r > 0);
    freqStats[freq] = {
      clients: fc.length,
      avgRate: rates.length > 0 ? rates.reduce((s, r) => s + r, 0) / rates.length : 0,
    };
  });

  return { brackets, freqStats };
}

// ============ COMPONENTS ============

function LandingPage({ onEnter }: { onEnter: () => void }) {
  return (
    <div className="min-h-screen">
      {/* Hero */}
      <div className="max-w-5xl mx-auto px-6 pt-20 pb-16 text-center">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 bg-emerald-500/10 border border-emerald-500/20 rounded-full text-emerald-400 text-sm mb-8">
          ✨ Client retention intelligence for cleaning businesses
        </div>
        <h1 className="text-5xl md:text-6xl font-bold mb-6 bg-gradient-to-r from-white to-gray-400 bg-clip-text text-transparent">
          Stop Losing Clients<br />You Didn&apos;t Know Were Unhappy
        </h1>
        <p className="text-xl text-gray-400 max-w-2xl mx-auto mb-10">
          Cleaning businesses lose 30-40% of clients annually. CleanPulse predicts who&apos;s about to leave,
          shows you why, and tells you what to do about it — before it&apos;s too late.
        </p>
        <div className="flex gap-4 justify-center mb-16">
          <button onClick={onEnter} className="px-8 py-3 bg-emerald-500 hover:bg-emerald-600 text-white font-semibold rounded-lg transition">
            Try Live Demo →
          </button>
          <a href="#pricing" className="px-8 py-3 border border-gray-700 hover:border-gray-500 text-gray-300 font-semibold rounded-lg transition">
            See Pricing
          </a>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-8 max-w-2xl mx-auto mb-20">
          {[
            { n: "30-40%", l: "Annual client churn in cleaning" },
            { n: "$2,400", l: "Avg lifetime value per client" },
            { n: "5x", l: "Cheaper to retain than acquire" },
          ].map((s, i) => (
            <div key={i} className="text-center">
              <div className="text-3xl font-bold text-emerald-400">{s.n}</div>
              <div className="text-sm text-gray-500 mt-1">{s.l}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Features */}
      <div className="max-w-5xl mx-auto px-6 pb-20">
        <h2 className="text-3xl font-bold text-center mb-12">Five Intelligence Layers</h2>
        <div className="grid md:grid-cols-3 gap-6 mb-8">
          {[
            { icon: "💚", title: "Client Health Scores", desc: "A-F grades based on visit recency, cancellation patterns, complaints, and ratings. Know exactly who needs attention." },
            { icon: "🔮", title: "Churn Predictor", desc: "Flags at-risk clients BEFORE they cancel. See probability scores and the specific reasons driving them away." },
            { icon: "💰", title: "Revenue Intelligence", desc: "Monthly recurring revenue, revenue at risk from unhappy clients, and lost revenue from churned clients. Real-time P&L." },
          ].map((f, i) => (
            <div key={i} className="bg-gray-900 border border-gray-800 rounded-xl p-6">
              <div className="text-3xl mb-3">{f.icon}</div>
              <h3 className="text-lg font-semibold mb-2">{f.title}</h3>
              <p className="text-gray-400 text-sm">{f.desc}</p>
            </div>
          ))}
        </div>
        <div className="grid md:grid-cols-2 gap-6">
          {[
            { icon: "⭐", title: "Cleaner Performance Scoring", desc: "Track each cleaner's client retention rate, avg rating, cancellation rate, and revenue generated. Know who's keeping clients happy and who's driving them away." },
            { icon: "🎯", title: "Optimal Pricing Calculator", desc: "See what you charge by home size and frequency, where you're undercharging, and which price brackets have the best retention. Data-driven pricing." },
          ].map((f, i) => (
            <div key={i} className="bg-gray-900 border border-gray-800 rounded-xl p-6">
              <div className="text-3xl mb-3">{f.icon}</div>
              <h3 className="text-lg font-semibold mb-2">{f.title}</h3>
              <p className="text-gray-400 text-sm">{f.desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Pricing */}
      <div id="pricing" className="max-w-5xl mx-auto px-6 pb-20">
        <h2 className="text-3xl font-bold text-center mb-4">Simple Pricing</h2>
        <p className="text-center text-gray-400 mb-12">Cancel anytime. No contracts.</p>
        <div className="grid md:grid-cols-3 gap-6">
          {[
            { tier: "Starter", price: "Free", desc: "Up to 10 clients", features: ["Client health scores", "Basic churn alerts", "5 bookings/month", "1 cleaner"] },
            { tier: "Pro", price: "$12", desc: "Per month", features: ["Unlimited clients", "Full churn predictor", "Revenue intelligence", "Cleaner performance", "Pricing optimizer", "Unlimited bookings"], popular: true },
            { tier: "Business", price: "$29", desc: "Per month", features: ["Everything in Pro", "Multi-location", "Team management", "Email alerts", "CSV export", "Priority support"] },
          ].map((p, i) => (
            <div key={i} className={`rounded-xl p-6 ${p.popular ? "bg-emerald-500/10 border-2 border-emerald-500/30" : "bg-gray-900 border border-gray-800"}`}>
              {p.popular && <div className="text-emerald-400 text-xs font-bold uppercase mb-3">Most Popular</div>}
              <h3 className="text-xl font-bold">{p.tier}</h3>
              <div className="text-3xl font-bold mt-2">{p.price}</div>
              <div className="text-gray-500 text-sm mb-4">{p.desc}</div>
              <ul className="space-y-2">
                {p.features.map((f, j) => (
                  <li key={j} className="flex items-center gap-2 text-sm text-gray-300">
                    <span className="text-emerald-400">✓</span> {f}
                  </li>
                ))}
              </ul>
              <button onClick={onEnter} className={`w-full mt-6 py-2 rounded-lg font-semibold transition ${p.popular ? "bg-emerald-500 hover:bg-emerald-600 text-white" : "bg-gray-800 hover:bg-gray-700 text-gray-300"}`}>
                {p.price === "Free" ? "Start Free" : "Start Free Trial"}
              </button>
            </div>
          ))}
        </div>

        {/* Competitor comparison */}
        <div className="mt-12 bg-gray-900 border border-gray-800 rounded-xl p-6">
          <h3 className="text-lg font-semibold mb-4">Why switch from the big guys?</h3>
          <div className="grid grid-cols-4 gap-4 text-sm">
            <div></div>
            <div className="text-center font-semibold text-emerald-400">CleanPulse</div>
            <div className="text-center text-gray-500">ZenMaid</div>
            <div className="text-center text-gray-500">Jobber</div>
            {[
              ["Price", "$12/mo", "$49/mo", "$69/mo"],
              ["Client health scores", "✓", "✗", "✗"],
              ["Churn prediction", "✓", "✗", "✗"],
              ["Revenue at risk", "✓", "✗", "✗"],
              ["Cleaner performance", "✓", "Basic", "Basic"],
              ["Pricing optimizer", "✓", "✗", "✗"],
            ].map((row, i) => (
              <>{row.map((cell, j) => (
                <div key={`${i}-${j}`} className={`${j === 0 ? "text-gray-400" : "text-center"} ${j === 1 ? "text-emerald-400 font-semibold" : ""} py-1`}>{cell}</div>
              ))}</>
            ))}
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="border-t border-gray-800 py-8 text-center text-gray-500 text-sm">
        CleanPulse © 2026 — Built by Henry the Great 🗿
      </div>
    </div>
  );
}

// ============ APP DASHBOARD ============

export default function Home() {
  const [showApp, setShowApp] = useState(false);
  const [business, setBusiness] = useState<Business | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [cleaners, setCleaners] = useState<Cleaner[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [tab, setTab] = useState<"dashboard" | "clients" | "cleaners" | "bookings" | "health" | "churn" | "revenue" | "performance" | "pricing">("dashboard");
  const [loading, setLoading] = useState(false);

  // Form states
  const [showClientForm, setShowClientForm] = useState(false);
  const [showBookingForm, setShowBookingForm] = useState(false);
  const [showCleanerForm, setShowCleanerForm] = useState(false);
  const [showInteractionForm, setShowInteractionForm] = useState(false);
  const [selectedClient, setSelectedClient] = useState<string>("");

  // Client form
  const [cf, setCf] = useState({ name: "", email: "", phone: "", address: "", home_sqft: "", bedrooms: "", bathrooms: "", frequency: "biweekly", rate: "", notes: "" });
  // Booking form
  const [bf, setBf] = useState({ client_id: "", cleaner_id: "", scheduled_date: "", duration_hours: "2.5", amount: "", status: "completed", rating: "", feedback: "" });
  // Cleaner form
  const [clf, setClf] = useState({ name: "", email: "", phone: "", hourly_rate: "25" });
  // Interaction form
  const [inf, setInf] = useState({ client_id: "", type: "complaint", note: "" });

  const loadData = useCallback(async (bizId: string) => {
    const [c, cl, b, i] = await Promise.all([
      supabase.from("clients").select("*").eq("business_id", bizId).order("name"),
      supabase.from("cleaners").select("*").eq("business_id", bizId).order("name"),
      supabase.from("bookings").select("*").eq("business_id", bizId).order("scheduled_date", { ascending: false }),
      supabase.from("interactions").select("*").eq("business_id", bizId).order("created_at", { ascending: false }),
    ]);
    setClients(c.data || []);
    setCleaners(cl.data || []);
    setBookings(b.data || []);
    setInteractions(i.data || []);
  }, []);

  const initBusiness = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.from("businesses").select("*").limit(1).single();
    if (data) {
      setBusiness(data);
      await loadData(data.id);
    } else {
      const { data: newBiz } = await supabase.from("businesses").insert({ name: "My Cleaning Co" }).select().single();
      if (newBiz) { setBusiness(newBiz); }
    }
    setLoading(false);
  }, [loadData]);

  useEffect(() => { if (showApp) initBusiness(); }, [showApp, initBusiness]);

  const seedData = async () => {
    if (!business) return;
    setLoading(true);
    await fetch("/api/seed", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: business.id }) });
    await loadData(business.id);
    setLoading(false);
  };

  const addClient = async () => {
    if (!business || !cf.name) return;
    await supabase.from("clients").insert({
      business_id: business.id, name: cf.name, email: cf.email, phone: cf.phone,
      address: cf.address, home_sqft: parseInt(cf.home_sqft) || null, bedrooms: parseInt(cf.bedrooms) || null,
      bathrooms: parseFloat(cf.bathrooms) || null, frequency: cf.frequency, rate: parseFloat(cf.rate) || null, notes: cf.notes,
    });
    setCf({ name: "", email: "", phone: "", address: "", home_sqft: "", bedrooms: "", bathrooms: "", frequency: "biweekly", rate: "", notes: "" });
    setShowClientForm(false);
    await loadData(business.id);
  };

  const addBooking = async () => {
    if (!business || !bf.client_id || !bf.scheduled_date) return;
    await supabase.from("bookings").insert({
      business_id: business.id, client_id: bf.client_id, cleaner_id: bf.cleaner_id || null,
      scheduled_date: bf.scheduled_date, duration_hours: parseFloat(bf.duration_hours),
      amount: parseFloat(bf.amount) || null, status: bf.status,
      rating: bf.rating ? parseInt(bf.rating) : null, feedback: bf.feedback || null,
    });
    setBf({ client_id: "", cleaner_id: "", scheduled_date: "", duration_hours: "2.5", amount: "", status: "completed", rating: "", feedback: "" });
    setShowBookingForm(false);
    await loadData(business.id);
  };

  const addCleaner = async () => {
    if (!business || !clf.name) return;
    await supabase.from("cleaners").insert({
      business_id: business.id, name: clf.name, email: clf.email, phone: clf.phone,
      hourly_rate: parseFloat(clf.hourly_rate),
    });
    setClf({ name: "", email: "", phone: "", hourly_rate: "25" });
    setShowCleanerForm(false);
    await loadData(business.id);
  };

  const addInteraction = async () => {
    if (!business || !inf.client_id) return;
    await supabase.from("interactions").insert({
      business_id: business.id, client_id: inf.client_id, type: inf.type, note: inf.note,
    });
    setInf({ client_id: "", type: "complaint", note: "" });
    setShowInteractionForm(false);
    await loadData(business.id);
  };

  if (!showApp) return <LandingPage onEnter={() => setShowApp(true)} />;

  const revenue = calcRevenue(clients, bookings);
  const pricing = calcOptimalPricing(clients, bookings);

  const tabs = [
    { id: "dashboard", label: "📊 Dashboard" },
    { id: "clients", label: "👥 Clients" },
    { id: "cleaners", label: "🧹 Cleaners" },
    { id: "bookings", label: "📅 Bookings" },
    { id: "health", label: "💚 Health" },
    { id: "churn", label: "🔮 Churn" },
    { id: "revenue", label: "💰 Revenue" },
    { id: "performance", label: "⭐ Performance" },
    { id: "pricing", label: "🎯 Pricing" },
  ];

  const inputClass = "w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-emerald-500";
  const btnClass = "px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-semibold rounded-lg transition";

  return (
    <div className="min-h-screen">
      {/* Header */}
      <div className="border-b border-gray-800 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-bold">🧹 CleanPulse</h1>
          <span className="text-gray-500 text-sm">{business?.name}</span>
        </div>
        <div className="flex gap-2">
          <button onClick={seedData} className="px-3 py-1.5 text-xs bg-gray-800 hover:bg-gray-700 rounded-lg transition" disabled={loading}>
            {loading ? "Loading..." : "Load Demo Data"}
          </button>
          <button onClick={() => setShowApp(false)} className="px-3 py-1.5 text-xs bg-gray-800 hover:bg-gray-700 rounded-lg transition">
            ← Landing
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-800 px-6 flex gap-1 overflow-x-auto">
        {tabs.map(t => (
          <button key={t.id} onClick={() => setTab(t.id as typeof tab)}
            className={`px-3 py-2.5 text-sm whitespace-nowrap transition ${tab === t.id ? "border-b-2 border-emerald-500 text-emerald-400" : "text-gray-500 hover:text-gray-300"}`}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="max-w-6xl mx-auto px-6 py-6">
        {/* DASHBOARD */}
        {tab === "dashboard" && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                { label: "Active Clients", value: revenue.monthlyActive, color: "text-emerald-400" },
                { label: "Monthly Revenue", value: `$${revenue.mrr.toLocaleString()}`, color: "text-blue-400" },
                { label: "Revenue at Risk", value: `$${revenue.revenueAtRisk.toLocaleString()}`, color: "text-yellow-400" },
                { label: "Churned Clients", value: revenue.churnedCount, color: "text-red-400" },
              ].map((s, i) => (
                <div key={i} className="bg-gray-900 border border-gray-800 rounded-xl p-4">
                  <div className="text-gray-500 text-xs uppercase mb-1">{s.label}</div>
                  <div className={`text-2xl font-bold ${s.color}`}>{s.value}</div>
                </div>
              ))}
            </div>

            {/* At-risk clients alert */}
            {(() => {
              const atRiskClients = clients.filter(c => {
                const churn = predictChurn(c, bookings, interactions);
                return churn.probability >= 40;
              }).sort((a, b) => predictChurn(b, bookings, interactions).probability - predictChurn(a, bookings, interactions).probability);

              return atRiskClients.length > 0 ? (
                <div className="bg-red-500/5 border border-red-500/20 rounded-xl p-4">
                  <h3 className="text-red-400 font-semibold mb-3">⚠️ Clients Needing Attention ({atRiskClients.length})</h3>
                  <div className="space-y-2">
                    {atRiskClients.slice(0, 5).map(c => {
                      const churn = predictChurn(c, bookings, interactions);
                      return (
                        <div key={c.id} className="flex items-center justify-between bg-gray-900/50 rounded-lg px-3 py-2">
                          <div>
                            <span className="font-medium">{c.name}</span>
                            <span className="text-gray-500 text-sm ml-2">{churn.reasons[0]}</span>
                          </div>
                          <span className={`text-sm font-semibold ${churn.color}`}>{churn.probability}% churn risk</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : clients.length > 0 ? (
                <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-xl p-4 text-emerald-400">
                  ✅ All clients looking healthy! No immediate churn risks detected.
                </div>
              ) : null;
            })()}

            {/* Recent bookings */}
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <h3 className="font-semibold mb-3">Recent Bookings</h3>
              {bookings.length === 0 ? (
                <p className="text-gray-500 text-sm">No bookings yet. Add some or load demo data.</p>
              ) : (
                <div className="space-y-2">
                  {bookings.slice(0, 8).map(b => {
                    const client = clients.find(c => c.id === b.client_id);
                    return (
                      <div key={b.id} className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-3">
                          <span className="text-gray-500">{b.scheduled_date}</span>
                          <span>{client?.name || "Unknown"}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          {b.rating && <span className="text-yellow-400">{"★".repeat(b.rating)}</span>}
                          <span className={b.status === "completed" ? "text-emerald-400" : b.status === "cancelled" ? "text-red-400" : "text-blue-400"}>
                            {b.status}
                          </span>
                          <span className="text-gray-400">${b.amount || 0}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* CLIENTS */}
        {tab === "clients" && (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-bold">Clients ({clients.length})</h2>
              <button onClick={() => setShowClientForm(!showClientForm)} className={btnClass}>+ Add Client</button>
            </div>
            {showClientForm && (
              <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 grid grid-cols-2 md:grid-cols-3 gap-3">
                <input placeholder="Name *" value={cf.name} onChange={e => setCf({...cf, name: e.target.value})} className={inputClass} />
                <input placeholder="Email" value={cf.email} onChange={e => setCf({...cf, email: e.target.value})} className={inputClass} />
                <input placeholder="Phone" value={cf.phone} onChange={e => setCf({...cf, phone: e.target.value})} className={inputClass} />
                <input placeholder="Address" value={cf.address} onChange={e => setCf({...cf, address: e.target.value})} className={inputClass} />
                <input placeholder="Sq ft" type="number" value={cf.home_sqft} onChange={e => setCf({...cf, home_sqft: e.target.value})} className={inputClass} />
                <input placeholder="Bedrooms" type="number" value={cf.bedrooms} onChange={e => setCf({...cf, bedrooms: e.target.value})} className={inputClass} />
                <input placeholder="Bathrooms" type="number" value={cf.bathrooms} onChange={e => setCf({...cf, bathrooms: e.target.value})} className={inputClass} />
                <select value={cf.frequency} onChange={e => setCf({...cf, frequency: e.target.value})} className={inputClass}>
                  <option value="weekly">Weekly</option>
                  <option value="biweekly">Biweekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="one-time">One-time</option>
                </select>
                <input placeholder="Rate ($)" type="number" value={cf.rate} onChange={e => setCf({...cf, rate: e.target.value})} className={inputClass} />
                <div className="col-span-2 md:col-span-3 flex gap-2">
                  <button onClick={addClient} className={btnClass}>Save Client</button>
                  <button onClick={() => setShowClientForm(false)} className="px-4 py-2 text-sm text-gray-400 hover:text-white transition">Cancel</button>
                </div>
              </div>
            )}
            <div className="space-y-2">
              {clients.map(c => {
                const health = calcHealthScore(c, bookings, interactions);
                return (
                  <div key={c.id} className="bg-gray-900 border border-gray-800 rounded-lg px-4 py-3 flex items-center justify-between">
                    <div>
                      <span className="font-medium">{c.name}</span>
                      <span className="text-gray-500 text-sm ml-3">{c.frequency} · ${c.rate || 0}</span>
                      {c.address && <span className="text-gray-600 text-sm ml-3">{c.address}</span>}
                    </div>
                    <div className="flex items-center gap-4">
                      <span className={`text-sm font-bold ${health.color}`}>{health.grade}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${
                        c.status === "active" ? "bg-emerald-500/10 text-emerald-400" :
                        c.status === "at-risk" ? "bg-yellow-500/10 text-yellow-400" :
                        c.status === "churned" ? "bg-red-500/10 text-red-400" :
                        "bg-gray-500/10 text-gray-400"
                      }`}>{c.status}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* CLEANERS */}
        {tab === "cleaners" && (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-bold">Cleaners ({cleaners.length})</h2>
              <button onClick={() => setShowCleanerForm(!showCleanerForm)} className={btnClass}>+ Add Cleaner</button>
            </div>
            {showCleanerForm && (
              <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 grid grid-cols-2 gap-3">
                <input placeholder="Name *" value={clf.name} onChange={e => setClf({...clf, name: e.target.value})} className={inputClass} />
                <input placeholder="Email" value={clf.email} onChange={e => setClf({...clf, email: e.target.value})} className={inputClass} />
                <input placeholder="Phone" value={clf.phone} onChange={e => setClf({...clf, phone: e.target.value})} className={inputClass} />
                <input placeholder="Hourly rate" type="number" value={clf.hourly_rate} onChange={e => setClf({...clf, hourly_rate: e.target.value})} className={inputClass} />
                <div className="col-span-2 flex gap-2">
                  <button onClick={addCleaner} className={btnClass}>Save Cleaner</button>
                  <button onClick={() => setShowCleanerForm(false)} className="px-4 py-2 text-sm text-gray-400 hover:text-white transition">Cancel</button>
                </div>
              </div>
            )}
            <div className="space-y-2">
              {cleaners.map(cl => {
                const perf = calcCleanerPerformance(cl, bookings, clients);
                return (
                  <div key={cl.id} className="bg-gray-900 border border-gray-800 rounded-lg px-4 py-3 flex items-center justify-between">
                    <div>
                      <span className="font-medium">{cl.name}</span>
                      <span className="text-gray-500 text-sm ml-3">${cl.hourly_rate}/hr</span>
                    </div>
                    <div className="flex items-center gap-4 text-sm">
                      <span className="text-gray-400">{perf.totalJobs} jobs</span>
                      {perf.avgRating > 0 && <span className="text-yellow-400">★ {perf.avgRating.toFixed(1)}</span>}
                      <span className="text-emerald-400">{perf.retentionRate.toFixed(0)}% retention</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* BOOKINGS */}
        {tab === "bookings" && (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-bold">Bookings ({bookings.length})</h2>
              <div className="flex gap-2">
                <button onClick={() => setShowInteractionForm(!showInteractionForm)} className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-sm font-semibold rounded-lg transition">+ Interaction</button>
                <button onClick={() => setShowBookingForm(!showBookingForm)} className={btnClass}>+ Add Booking</button>
              </div>
            </div>
            {showInteractionForm && (
              <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 grid grid-cols-2 gap-3">
                <select value={inf.client_id} onChange={e => setInf({...inf, client_id: e.target.value})} className={inputClass}>
                  <option value="">Select client...</option>
                  {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <select value={inf.type} onChange={e => setInf({...inf, type: e.target.value})} className={inputClass}>
                  <option value="complaint">Complaint</option>
                  <option value="compliment">Compliment</option>
                  <option value="request">Request</option>
                  <option value="cancellation">Cancellation</option>
                  <option value="reschedule">Reschedule</option>
                </select>
                <input placeholder="Note" value={inf.note} onChange={e => setInf({...inf, note: e.target.value})} className={`${inputClass} col-span-2`} />
                <div className="col-span-2 flex gap-2">
                  <button onClick={addInteraction} className={btnClass}>Save Interaction</button>
                  <button onClick={() => setShowInteractionForm(false)} className="px-4 py-2 text-sm text-gray-400 hover:text-white transition">Cancel</button>
                </div>
              </div>
            )}
            {showBookingForm && (
              <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 grid grid-cols-2 md:grid-cols-3 gap-3">
                <select value={bf.client_id} onChange={e => setBf({...bf, client_id: e.target.value})} className={inputClass}>
                  <option value="">Select client *</option>
                  {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <select value={bf.cleaner_id} onChange={e => setBf({...bf, cleaner_id: e.target.value})} className={inputClass}>
                  <option value="">Select cleaner</option>
                  {cleaners.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <input type="date" value={bf.scheduled_date} onChange={e => setBf({...bf, scheduled_date: e.target.value})} className={inputClass} />
                <input placeholder="Duration (hrs)" type="number" value={bf.duration_hours} onChange={e => setBf({...bf, duration_hours: e.target.value})} className={inputClass} />
                <input placeholder="Amount ($)" type="number" value={bf.amount} onChange={e => setBf({...bf, amount: e.target.value})} className={inputClass} />
                <select value={bf.status} onChange={e => setBf({...bf, status: e.target.value})} className={inputClass}>
                  <option value="scheduled">Scheduled</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                  <option value="no-show">No-show</option>
                </select>
                <input placeholder="Rating (1-5)" type="number" min="1" max="5" value={bf.rating} onChange={e => setBf({...bf, rating: e.target.value})} className={inputClass} />
                <input placeholder="Feedback" value={bf.feedback} onChange={e => setBf({...bf, feedback: e.target.value})} className={`${inputClass} col-span-2`} />
                <div className="col-span-2 md:col-span-3 flex gap-2">
                  <button onClick={addBooking} className={btnClass}>Save Booking</button>
                  <button onClick={() => setShowBookingForm(false)} className="px-4 py-2 text-sm text-gray-400 hover:text-white transition">Cancel</button>
                </div>
              </div>
            )}
            <div className="space-y-2">
              {bookings.map(b => {
                const client = clients.find(c => c.id === b.client_id);
                const cleaner = cleaners.find(c => c.id === b.cleaner_id);
                return (
                  <div key={b.id} className="bg-gray-900 border border-gray-800 rounded-lg px-4 py-3 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="text-gray-500 text-sm">{b.scheduled_date}</span>
                      <span className="font-medium">{client?.name || "?"}</span>
                      {cleaner && <span className="text-gray-500 text-sm">→ {cleaner.name}</span>}
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      {b.rating && <span className="text-yellow-400">{"★".repeat(b.rating)}</span>}
                      <span className={b.status === "completed" ? "text-emerald-400" : b.status === "cancelled" ? "text-red-400" : b.status === "no-show" ? "text-orange-400" : "text-blue-400"}>
                        {b.status}
                      </span>
                      <span className="text-gray-400">${b.amount || 0}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* HEALTH SCORES */}
        {tab === "health" && (
          <div className="space-y-4">
            <h2 className="text-xl font-bold">💚 Client Health Scores</h2>
            <p className="text-gray-400 text-sm">Health scores combine visit recency, cancellation rate, complaints, and ratings into a single A-F grade.</p>
            <div className="space-y-2">
              {clients.sort((a, b) => calcHealthScore(a, bookings, interactions).score - calcHealthScore(b, bookings, interactions).score).map(c => {
                const health = calcHealthScore(c, bookings, interactions);
                return (
                  <div key={c.id} className="bg-gray-900 border border-gray-800 rounded-lg px-4 py-3">
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-3">
                        <span className={`text-2xl font-bold ${health.color}`}>{health.grade}</span>
                        <span className="font-medium">{c.name}</span>
                        <span className="text-gray-500 text-sm">{c.frequency} · ${c.rate || 0}</span>
                      </div>
                      <span className={`text-sm ${health.color}`}>{health.score}/100</span>
                    </div>
                    <div className="w-full bg-gray-800 rounded-full h-1.5 mb-2">
                      <div className={`h-1.5 rounded-full ${health.score >= 80 ? "bg-emerald-500" : health.score >= 60 ? "bg-blue-500" : health.score >= 40 ? "bg-yellow-500" : health.score >= 20 ? "bg-orange-500" : "bg-red-500"}`} style={{ width: `${health.score}%` }} />
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      {health.factors.map((f, i) => (
                        <span key={i} className="text-xs px-2 py-0.5 bg-gray-800 rounded text-gray-400">{f}</span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* CHURN PREDICTOR */}
        {tab === "churn" && (
          <div className="space-y-4">
            <h2 className="text-xl font-bold">🔮 Churn Predictor</h2>
            <p className="text-gray-400 text-sm">Identifies clients most likely to leave. Take action before they ghost you.</p>
            <div className="grid grid-cols-3 gap-4 mb-4">
              {[
                { label: "High Risk", count: clients.filter(c => predictChurn(c, bookings, interactions).probability >= 70).length, color: "text-red-400" },
                { label: "Medium Risk", count: clients.filter(c => { const p = predictChurn(c, bookings, interactions).probability; return p >= 40 && p < 70; }).length, color: "text-yellow-400" },
                { label: "Low Risk", count: clients.filter(c => predictChurn(c, bookings, interactions).probability < 40).length, color: "text-emerald-400" },
              ].map((s, i) => (
                <div key={i} className="bg-gray-900 border border-gray-800 rounded-xl p-4 text-center">
                  <div className={`text-3xl font-bold ${s.color}`}>{s.count}</div>
                  <div className="text-gray-500 text-sm">{s.label}</div>
                </div>
              ))}
            </div>
            <div className="space-y-2">
              {clients.sort((a, b) => predictChurn(b, bookings, interactions).probability - predictChurn(a, bookings, interactions).probability).map(c => {
                const churn = predictChurn(c, bookings, interactions);
                return (
                  <div key={c.id} className="bg-gray-900 border border-gray-800 rounded-lg px-4 py-3">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-3">
                        <span className={`text-sm font-bold px-2 py-0.5 rounded ${churn.risk === "HIGH" ? "bg-red-500/10 text-red-400" : churn.risk === "MEDIUM" ? "bg-yellow-500/10 text-yellow-400" : "bg-emerald-500/10 text-emerald-400"}`}>
                          {churn.risk}
                        </span>
                        <span className="font-medium">{c.name}</span>
                      </div>
                      <span className={`font-semibold ${churn.color}`}>{churn.probability}%</span>
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      {churn.reasons.map((r, i) => (
                        <span key={i} className="text-xs px-2 py-0.5 bg-gray-800 rounded text-gray-400">{r}</span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* REVENUE INTELLIGENCE */}
        {tab === "revenue" && (
          <div className="space-y-6">
            <h2 className="text-xl font-bold">💰 Revenue Intelligence</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                { label: "Monthly Recurring", value: `$${revenue.mrr.toLocaleString()}`, color: "text-emerald-400" },
                { label: "Total Earned", value: `$${revenue.totalRevenue.toLocaleString()}`, color: "text-blue-400" },
                { label: "Revenue at Risk", value: `$${revenue.revenueAtRisk.toLocaleString()}`, color: "text-yellow-400", sub: "From at-risk/paused clients" },
                { label: "Lost Monthly Revenue", value: `$${revenue.lostRevenue.toLocaleString()}`, color: "text-red-400", sub: "From churned clients" },
              ].map((s, i) => (
                <div key={i} className="bg-gray-900 border border-gray-800 rounded-xl p-4">
                  <div className="text-gray-500 text-xs uppercase mb-1">{s.label}</div>
                  <div className={`text-2xl font-bold ${s.color}`}>{s.value}</div>
                  {s.sub && <div className="text-gray-600 text-xs mt-1">{s.sub}</div>}
                </div>
              ))}
            </div>

            {/* Revenue by frequency */}
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <h3 className="font-semibold mb-3">Revenue by Frequency</h3>
              <div className="space-y-2">
                {["weekly", "biweekly", "monthly", "one-time"].map(freq => {
                  const fc = clients.filter(c => c.frequency === freq && c.status === "active");
                  const monthlyRev = fc.reduce((s, c) => {
                    const mult = freq === "weekly" ? 4 : freq === "biweekly" ? 2 : freq === "monthly" ? 1 : 0;
                    return s + (c.rate || 0) * mult;
                  }, 0);
                  return (
                    <div key={freq} className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <span className="capitalize text-sm">{freq}</span>
                        <span className="text-gray-500 text-sm">{fc.length} clients</span>
                      </div>
                      <span className="text-emerald-400 font-semibold">${monthlyRev.toLocaleString()}/mo</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Annualized projections */}
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <h3 className="font-semibold mb-3">Annual Projections</h3>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <div className="text-gray-500 text-xs mb-1">If No Churn</div>
                  <div className="text-2xl font-bold text-emerald-400">${(revenue.mrr * 12).toLocaleString()}</div>
                </div>
                <div>
                  <div className="text-gray-500 text-xs mb-1">Projected (with at-risk)</div>
                  <div className="text-2xl font-bold text-yellow-400">${((revenue.mrr - revenue.revenueAtRisk * 0.5) * 12).toLocaleString()}</div>
                </div>
                <div>
                  <div className="text-gray-500 text-xs mb-1">Already Lost/Year</div>
                  <div className="text-2xl font-bold text-red-400">${(revenue.lostRevenue * 12).toLocaleString()}</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* CLEANER PERFORMANCE */}
        {tab === "performance" && (
          <div className="space-y-4">
            <h2 className="text-xl font-bold">⭐ Cleaner Performance</h2>
            <p className="text-gray-400 text-sm">Which cleaners keep clients coming back?</p>
            <div className="space-y-3">
              {cleaners.map(cl => {
                const perf = calcCleanerPerformance(cl, bookings, clients);
                return (
                  <div key={cl.id} className="bg-gray-900 border border-gray-800 rounded-xl p-4">
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="font-semibold text-lg">{cl.name}</h3>
                      <span className="text-gray-400 text-sm">${cl.hourly_rate}/hr</span>
                    </div>
                    <div className="grid grid-cols-5 gap-4 text-center">
                      {[
                        { label: "Jobs", value: perf.totalJobs, color: "text-blue-400" },
                        { label: "Avg Rating", value: perf.avgRating > 0 ? `${perf.avgRating.toFixed(1)}/5` : "—", color: perf.avgRating >= 4 ? "text-emerald-400" : perf.avgRating >= 3 ? "text-yellow-400" : "text-red-400" },
                        { label: "Retention", value: `${perf.retentionRate.toFixed(0)}%`, color: perf.retentionRate >= 70 ? "text-emerald-400" : perf.retentionRate >= 50 ? "text-yellow-400" : "text-red-400" },
                        { label: "Cancel Rate", value: `${perf.cancelRate.toFixed(0)}%`, color: perf.cancelRate <= 10 ? "text-emerald-400" : perf.cancelRate <= 20 ? "text-yellow-400" : "text-red-400" },
                        { label: "Revenue", value: `$${perf.totalRevenue.toLocaleString()}`, color: "text-emerald-400" },
                      ].map((s, i) => (
                        <div key={i}>
                          <div className={`text-xl font-bold ${s.color}`}>{s.value}</div>
                          <div className="text-gray-500 text-xs">{s.label}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* PRICING OPTIMIZER */}
        {tab === "pricing" && (
          <div className="space-y-6">
            <h2 className="text-xl font-bold">🎯 Pricing Optimizer</h2>
            <p className="text-gray-400 text-sm">See what you charge by home size and frequency. Find where you&apos;re leaving money on the table.</p>

            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <h3 className="font-semibold mb-3">By Home Size</h3>
              <div className="space-y-3">
                {Object.entries(pricing.brackets).map(([label, data]) => (
                  <div key={label} className="flex items-center justify-between">
                    <div>
                      <span className="text-sm">{label}</span>
                      <span className="text-gray-500 text-sm ml-2">({data.clients} clients)</span>
                    </div>
                    <div className="flex items-center gap-4 text-sm">
                      <span className="text-emerald-400 font-semibold">${data.avgRate.toFixed(0)} avg</span>
                      <span className="text-gray-400">{data.completions} completed</span>
                      <span className="text-red-400">{data.cancellations} cancelled</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <h3 className="font-semibold mb-3">By Frequency</h3>
              <div className="space-y-3">
                {Object.entries(pricing.freqStats).map(([freq, data]) => (
                  <div key={freq} className="flex items-center justify-between">
                    <div>
                      <span className="text-sm capitalize">{freq}</span>
                      <span className="text-gray-500 text-sm ml-2">({data.clients} clients)</span>
                    </div>
                    <span className="text-emerald-400 font-semibold">${data.avgRate.toFixed(0)} avg rate</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Pricing insight */}
            <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-xl p-4">
              <h3 className="text-emerald-400 font-semibold mb-2">💡 Pricing Insights</h3>
              <ul className="text-sm text-gray-300 space-y-1">
                {(() => {
                  const insights: string[] = [];
                  const weeklyRate = pricing.freqStats.weekly?.avgRate || 0;
                  const biweeklyRate = pricing.freqStats.biweekly?.avgRate || 0;
                  if (weeklyRate > 0 && biweeklyRate > 0 && weeklyRate >= biweeklyRate) {
                    insights.push("Weekly clients pay the same or more per visit than biweekly — consider a loyalty discount to lock in weekly commitments.");
                  }
                  if (biweeklyRate > 0 && weeklyRate > 0 && biweeklyRate > weeklyRate * 1.1) {
                    insights.push(`Biweekly rate ($${biweeklyRate.toFixed(0)}) is higher per visit than weekly ($${weeklyRate.toFixed(0)}) — frequency discount is working.`);
                  }
                  Object.entries(pricing.brackets).forEach(([label, data]) => {
                    if (data.clients >= 2 && data.cancellations > data.completions * 0.3) {
                      insights.push(`${label} has high cancellation rate — you may be overpricing this bracket.`);
                    }
                  });
                  if (insights.length === 0) insights.push("Add more clients and booking data to unlock pricing insights.");
                  return insights.map((ins, i) => <li key={i}>• {ins}</li>);
                })()}
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
