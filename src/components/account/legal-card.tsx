"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LEGAL_DOCS } from "@/lib/legal-docs";
import { useOperator } from "@/components/operator-provider";

const DOCS = LEGAL_DOCS;

export function LegalCard() {
  const BASE = useOperator().siteUrl;
  const [openId, setOpenId] = useState<string | null>(null);
  const doc = DOCS.find((d) => d.id === openId) ?? null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Legal</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-text-3">
          Cómo cuidamos tus datos y los de tus clientes, qué usamos de ellos y bajo qué condiciones funciona el servicio.
        </p>
        <div className="flex flex-wrap gap-2">
          {DOCS.map((d) => (
            <Button
              key={d.id}
              size="sm"
              variant={d.id === openId ? "default" : "outline"}
              onClick={() => setOpenId(d.id === openId ? null : d.id)}
            >
              {d.label}
            </Button>
          ))}
        </div>
        {doc && (
          <div className="space-y-2">
            <iframe
              key={doc.id}
              title={doc.label}
              src={`${BASE}${doc.path}`}
              className="h-[70vh] w-full rounded-md border border-border bg-white"
              referrerPolicy="strict-origin-when-cross-origin"
            />
            <a
              href={`${BASE}${doc.path}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-text-3 hover:underline"
            >
              Abrir en una pestaña nueva
            </a>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
