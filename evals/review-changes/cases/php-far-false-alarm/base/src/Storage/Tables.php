<?php

declare(strict_types=1);

namespace App\Storage;

use App\Http\Session;
use PDO;

final class Tables
{
    public function __construct(private readonly PDO $connection, private readonly Session $session)
    {
    }

    public function select(string $table): Query
    {
        return (new Query($this->connection, $table))->where('account_id', $this->session->accountId());
    }
}
