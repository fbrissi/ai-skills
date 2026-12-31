<?php

declare(strict_types=1);

namespace App\Invoices;

use App\Http\Response;
use App\Http\Session;

final class DownloadInvoice
{
    public function __construct(
        private readonly InvoiceRepository $invoices,
        private readonly Session $session,
    ) {
    }

    public function __invoke(int $invoiceId): Response
    {
        $invoice = $this->invoices->find($invoiceId);

        if ($invoice === null || $invoice->accountId !== $this->session->accountId()) {
            return Response::notFound();
        }

        return Response::file($invoice->path);
    }
}
