// L'application elle-même est la page public/app.html ; ce gabarit ne sert qu'aux pages d'erreur de Next.
export const metadata = { title: "Carnet" };
export default function RootLayout({ children }) {
  return (
    <html lang="fr">
      <body style={{ background: "#faf7f2", color: "#22201c", fontFamily: "system-ui, sans-serif" }}>{children}</body>
    </html>
  );
}
