<?php

declare(strict_types=1);

namespace App\Invoices;

final readonly class Invoice
{
    public function __construct(public int $id, public int $accountId, public string $path)
    {
    }
}
