import { useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { Toaster } from "@/components/ui/toaster";
import FolioApp from "@/pages/FolioApp";
import { ThemeProvider } from "@/components/ThemeProvider";

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <FolioApp />
        <Toaster />
      </ThemeProvider>
    </QueryClientProvider>
  );
}
