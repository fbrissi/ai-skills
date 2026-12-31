<?php

declare(strict_types=1);

namespace App\Invoices;

use App\Http\Response;

final class DownloadInvoice
{
    public function __construct(
        private readonly InvoiceRepository $invoices,
    ) {
    }

    public function __invoke(int $invoiceId): Response
    {
        $invoice = $this->invoices->find($invoiceId);

        if ($invoice === null) {
            return Response::notFound();
        }

        return Response::file($invoice->path);
    }
}
