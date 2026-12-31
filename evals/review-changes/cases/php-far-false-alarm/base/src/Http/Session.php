<?php

declare(strict_types=1);

namespace App\Http;

final readonly class Session
{
    public function __construct(private int $accountId)
    {
    }

    public function accountId(): int
    {
        return $this->accountId;
    }
}
