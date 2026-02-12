import "./globals.css";

export const metadata = {
  title: "SolProbe Control Center",
  description: "Test, simulate, audit and function-run smart contracts across chains",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
