<?php

declare(strict_types=1);

namespace App\Invoices;

use App\Storage\Tables;

final class InvoiceRepository
{
    public function __construct(private readonly Tables $tables)
    {
    }

    public function find(int $id): ?Invoice
    {
        $row = $this->tables->select('invoices')->where('id', $id)->first();

        return $row === null ? null : new Invoice((int) $row['id'], (int) $row['account_id'], $row['path']);
    }
}
