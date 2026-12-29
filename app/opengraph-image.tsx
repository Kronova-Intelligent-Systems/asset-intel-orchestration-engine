import { ImageResponse } from "next/og"

export const alt = "Kronova: post-quantum secure agent commerce"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

const pillars = ["ML-KEM sealed mandates", "ML-DSA signed agents", "QUAS policy enforcement", "Canton settlement"]

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "#071226",
          color: "#F4F7FB",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 10,
              background: "#0047AB",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 28,
              fontWeight: 700,
            }}
          >
            K
          </div>
          <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: 6 }}>KRONOVA</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
          <div style={{ fontSize: 24, color: "#22C3D6", letterSpacing: 4, fontWeight: 700 }}>
            POST-QUANTUM SECURE AGENT COMMERCE
          </div>
          <div style={{ fontSize: 76, fontWeight: 800, lineHeight: 1.05, display: "flex", flexWrap: "wrap" }}>
            Agents that pay each other, secured for the post-quantum era.
          </div>
        </div>

        <div style={{ display: "flex", gap: 14 }}>
          {pillars.map((pillar) => (
            <div
              key={pillar}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "12px 24px",
                borderRadius: 999,
                border: "2px solid #1E3A66",
                color: "#B9C7DD",
                fontSize: 20,
                whiteSpace: "nowrap",
              }}
            >
              {pillar}
            </div>
          ))}
        </div>
      </div>
    ),
    { ...size },
  )
}
